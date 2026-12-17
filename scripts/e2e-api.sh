#!/usr/bin/env bash
# API end-to-end test: starts the production server (`next start`) against a
# throwaway database and exercises the API with curl. Run `npm run build` first.
#
# Environment (all optional):
#   E2E_PORT          port for the server (default 3456)
#   E2E_DB_PATH       SQLite file for the run (default data/e2e-padel.db; deleted first)
#   E2E_LOG_DIR       where the server log goes (default $RUNNER_TEMP, else $TMPDIR, else /tmp)
#   E2E_START_TIMEOUT seconds to wait for the server to answer (default 60)
#   JWT_SECRET        session signing secret, at least 32 characters
#                     (default: a random one generated for this run)
#   ALLOWED_ORIGINS   CORS allow-list (default: the e2e test origin below)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${E2E_PORT:-3456}"
BASE="http://127.0.0.1:$PORT"
DB="${E2E_DB_PATH:-$ROOT/data/e2e-padel.db}"
LOG_DIR="${E2E_LOG_DIR:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}}"
LOG="$LOG_DIR/padel-e2e-server.log"
START_TIMEOUT="${E2E_START_TIMEOUT:-60}"
ALLOWED_ORIGIN='http://e2e-client.test'

PID=''
SERVER_STARTED=''
COOKIE_JAR=''
STEP='setup'

fail() {
  echo "FAIL [$STEP]: $*" >&2
  exit 1
}

show_log() {
  echo "----- server log ($LOG) -----" >&2
  if [ -s "$LOG" ]; then tail -n 80 "$LOG" >&2; else echo '(empty)' >&2; fi
  echo '----- end of server log -----' >&2
}

cleanup() {
  local status=$?
  if [ -n "$PID" ] && kill -0 "$PID" 2>/dev/null; then
    kill "$PID" 2>/dev/null || true
    wait "$PID" 2>/dev/null || true
  fi
  [ -n "$COOKIE_JAR" ] && rm -f "$COOKIE_JAR"
  if [ "$status" -ne 0 ]; then
    [ -n "$SERVER_STARTED" ] && show_log
    echo "e2e failed (exit $status) at step: $STEP" >&2
  fi
  exit "$status"
}
trap cleanup EXIT

cd "$ROOT"

# --- preconditions --------------------------------------------------------
[ -f .next/BUILD_ID ] || fail 'no production build found (.next/BUILD_ID); run `npm run build` first'
command -v curl >/dev/null || fail 'curl is required'
command -v python3 >/dev/null || fail 'python3 is required'

if curl -s -o /dev/null --max-time 2 "$BASE/"; then
  fail "port $PORT is already in use; stop that process or set E2E_PORT"
fi

if [ -z "${JWT_SECRET:-}" ]; then
  # next start runs in production mode, which requires a secret of at least
  # 32 characters. Generate one per run instead of keeping one in the repo.
  JWT_SECRET="$(node -e "process.stdout.write(require('crypto').randomBytes(48).toString('base64'))")"
fi
[ "${#JWT_SECRET}" -ge 32 ] || fail 'JWT_SECRET must be at least 32 characters'
export JWT_SECRET
export ALLOWED_ORIGINS="${ALLOWED_ORIGINS:-$ALLOWED_ORIGIN}"
# One trusted proxy hop (the default), whatever .env.local says: the
# X-Forwarded-For step below relies on it.
export TRUSTED_PROXY_HOPS=1

mkdir -p "$(dirname "$DB")" "$LOG_DIR"
rm -f "$DB"
export TURSO_DATABASE_URL="file:$DB"
: >"$LOG"

# --- start the server -----------------------------------------------------
STEP='start server'
# Run the next binary directly (not through npm) so $PID is the server itself
# and the cleanup trap stops it.
"$ROOT/node_modules/.bin/next" start -p "$PORT" -H 127.0.0.1 >"$LOG" 2>&1 &
PID=$!
SERVER_STARTED=1

deadline=$((SECONDS + START_TIMEOUT))
until curl -s -o /dev/null --max-time 2 "$BASE/api/me"; do
  if ! kill -0 "$PID" 2>/dev/null; then
    wait "$PID" 2>/dev/null && code=0 || code=$?
    PID=''
    fail "server exited with code $code before answering on $BASE"
  fi
  if [ "$SECONDS" -ge "$deadline" ]; then
    fail "server did not answer on $BASE within ${START_TIMEOUT}s"
  fi
  sleep 0.5
done
echo "Server up on $BASE (log: $LOG)"

# --- helpers --------------------------------------------------------------
COOKIE_JAR="$(mktemp)"
STATUS=''
BODY=''

# request METHOD PATH [JSON_BODY] -> sets STATUS and BODY
request() {
  local method="$1" path="$2" data="${3:-}" out
  local args=(-s -b "$COOKIE_JAR" -c "$COOKIE_JAR" -X "$method" -w '\n%{http_code}' --max-time 15)
  if [ -n "$data" ]; then
    args+=(-H 'Content-Type: application/json' -d "$data")
  fi
  out="$(curl "${args[@]}" "$BASE$path")" || fail "$method $path: no response from server (curl exit $?)"
  STATUS="${out##*$'\n'}"
  BODY="${out%$'\n'*}"
}

# expect_status CODE -> fails with the request's status and body otherwise
expect_status() {
  [ "$STATUS" = "$1" ] || fail "expected HTTP $1, got HTTP $STATUS; body: $BODY"
}

expect_body() {
  printf '%s' "$BODY" | grep -qi -- "$1" || fail "response does not contain '$1'; HTTP $STATUS; body: $BODY"
}

# json_get EXPR -> evaluates a Python expression on the parsed body `j`
json_get() {
  printf '%s' "$BODY" | python3 -c "import sys,json; j=json.load(sys.stdin); print($1)" 2>/dev/null \
    || fail "could not read $1 from response; HTTP $STATUS; body: $BODY"
}

ok() {
  echo "OK: $STEP"
}

# --- scenarios ------------------------------------------------------------
STEP='/api/me has no user before login'
request GET /api/me
expect_status 200
expect_body '"user":null'
ok

# Before Alex registers, so the session cookie ends up as Alex's.
STEP='register rejects a Unicode case variant of a taken username with 409'
request POST /api/auth/register '{"username":"\u00c9mile","email":"emile@e2e.test","password":"password123"}'
expect_status 201
request POST /api/auth/register '{"username":"\u00e9mile","email":"emile2@e2e.test","password":"password123"}'
expect_status 409
expect_body '"Username or email already taken"'
ok

STEP='register trims the username and rejects one shorter than 2 characters with 400'
request POST /api/auth/register '{"username":"   ","email":"blank@e2e.test","password":"password123"}'
expect_status 400
expect_body '"Username must be at least 2 characters"'
request POST /api/auth/register '{"username":"  Ana  ","email":"ana@e2e.test","password":"password123"}'
expect_status 201
[ "$(json_get "j['username']")" = "Ana" ] || fail "username not trimmed; body: $BODY"
ok

# Two registrations at once whose emails differ only in case: exactly one
# wins, the other gets 409 (not 500, and not a second account). No cookie
# jar, so the session cookie stays untouched.
STEP='register lets only one of two simultaneous case-variant emails succeed'
RACE_DIR="$(mktemp -d)"
curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X POST -H 'Content-Type: application/json' \
  -d '{"username":"Racer One","email":"race@e2e.test","password":"password123"}' \
  "$BASE/api/auth/register" >"$RACE_DIR/a" &
RACE_A=$!
curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X POST -H 'Content-Type: application/json' \
  -d '{"username":"Racer Two","email":"RACE@e2e.test","password":"password123"}' \
  "$BASE/api/auth/register" >"$RACE_DIR/b" &
RACE_B=$!
wait "$RACE_A" "$RACE_B" || true
RACE_CODES="$(sort "$RACE_DIR/a" "$RACE_DIR/b" | tr '\n' ' ')"
rm -rf "$RACE_DIR"
[ "$(printf '%s' "$RACE_CODES" | tr -d '\n')" = "201 409 " ] || fail "expected one 201 and one 409, got: $RACE_CODES"
ok

STEP='register Alex'
request POST /api/auth/register '{"username":"Alex","email":"alex@e2e.test","password":"password123"}'
expect_status 201
ALEX_ID="$(json_get "j['userId']")"
ok

STEP='login matches the email case-insensitively'
request POST /api/auth/login '{"email":"ALEX@E2E.test","password":"password123"}'
expect_status 200
expect_body '"Alex"'
[ "$(json_get "j['userId']")" = "$ALEX_ID" ] || fail "login returned another user; body: $BODY"
ok

STEP='register and login reject a body that is not JSON with 400'
request POST /api/auth/register 'not json'
expect_status 400
expect_body '"Invalid JSON body"'
request POST /api/auth/login 'not json'
expect_status 400
expect_body '"Invalid JSON body"'
ok

STEP='register and login reject a JSON body that is not an object with 400'
request POST /api/auth/register 'null'
expect_status 400
expect_body '"Invalid JSON body"'
request POST /api/auth/login 'null'
expect_status 400
expect_body '"Invalid JSON body"'
ok

STEP='register and login reject a field that is not a string with 400'
request POST /api/auth/register '{"username":"u1","email":"u1@e2e.test","password":123}'
expect_status 400
expect_body '"password must be a string"'
request POST /api/auth/login '{"email":"alex@e2e.test","password":123}'
expect_status 400
expect_body '"password must be a string"'
request POST /api/auth/login '{"email":{"x":1},"password":"password123"}'
expect_status 400
expect_body '"email must be a string"'
ok

STEP='session cookie authenticates /api/me'
request GET /api/me
expect_status 200
expect_body '"Alex"'
ok

STEP='search returns Alex'
request GET '/api/users?q=Ale'
expect_status 200
expect_body '"Alex"'
ok

STEP='create guest Bob'
request POST /api/users '{"username":"Bob"}'
expect_status 201
expect_body '"created":true'
BOB_ID="$(json_get "j['id']")"
ok

STEP='case-insensitive guest reuse'
request POST /api/users '{"username":"bob"}'
expect_status 200
expect_body '"created":false'
[ "$(json_get "j['id']")" = "$BOB_ID" ] || fail "bob resolved to a different id than Bob ($BOB_ID); body: $BODY"
ok

STEP='a Unicode case variant resolves to the registered user'
request POST /api/users '{"username":"\u00c9MILE"}'
expect_status 200
expect_body '"created":false'
ok

STEP='create guests Cara and Dana'
request POST /api/users '{"username":"Cara"}'
expect_status 201
CARA_ID="$(json_get "j['id']")"
request POST /api/users '{"username":"Dana"}'
expect_status 201
DANA_ID="$(json_get "j['id']")"
ok

STEP='names made only of invisible characters are rejected with 400 (#91)'
request POST /api/users '{"username":"\u200b\u200b"}'
expect_status 400
expect_body '"Player name must be at least 2 characters"'
request POST /api/auth/register '{"username":"\u200b\u2060\ufeff","email":"invisible@e2e.test","password":"password123"}'
expect_status 400
expect_body '"Username must be at least 2 characters"'
request POST /api/users '{"username":"Zo\u00eb"}'
expect_status 201
ok

STEP='record match with linked players'
request POST /api/matches "{\"team1_player1\":{\"userId\":$ALEX_ID},\"team1_player2\":{\"userId\":$BOB_ID},\"team2_player1\":{\"userId\":$CARA_ID},\"team2_player2\":{\"username\":\"Dana\"},\"team1_sets\":2,\"team2_sets\":1}"
expect_status 201
expect_body '"matchId"'
ok

STEP='reject duplicate players'
request POST /api/matches "{\"team1_player1\":{\"userId\":$ALEX_ID},\"team1_player2\":{\"userId\":$ALEX_ID},\"team2_player1\":{\"userId\":$CARA_ID},\"team2_player2\":{\"userId\":$DANA_ID},\"team1_sets\":1,\"team2_sets\":0}"
expect_status 400
expect_body 'different'
ok

STEP='record second match'
request POST /api/matches "{\"team1_player1\":{\"userId\":$ALEX_ID},\"team1_player2\":{\"userId\":$CARA_ID},\"team2_player1\":{\"userId\":$BOB_ID},\"team2_player2\":{\"userId\":$DANA_ID},\"team1_sets\":2,\"team2_sets\":0}"
expect_status 201
expect_body '"matchId"'
ok

STEP='list matches returns both, recorded by Alex'
request GET /api/matches
expect_status 200
LISTED="$(json_get "sorted((m['team1_player2'], m['recorded_by']) for m in j['matches'])")"
[ "$LISTED" = "[('Bob', 'Alex'), ('Cara', 'Alex')]" ] || fail "expected two matches recorded by Alex, got $LISTED; body: $BODY"
ok

STEP='list matches pages newest first with total'
request GET '/api/matches?page=1&pageSize=1'
expect_status 200
PAGE1="$(json_get "(j['total'], j['page'], j['pageSize'], [m['id'] for m in j['matches']])")"
FIRST_ID="$(json_get "j['matches'][0]['id']")"
request GET '/api/matches?page=2&pageSize=1'
expect_status 200
SECOND_ID="$(json_get "j['matches'][0]['id']")"
[ "$PAGE1" = "(2, 1, 1, [$FIRST_ID])" ] || fail "unexpected first page $PAGE1; body: $BODY"
[ "$FIRST_ID" -gt "$SECOND_ID" ] || fail "expected newest match ($FIRST_ID) before older ($SECOND_ID)"
request GET '/api/matches?page=3&pageSize=1'
expect_status 200
[ "$(json_get "(j['total'], j['matches'])")" = '(2, [])' ] || fail "expected empty page past the end; body: $BODY"
request GET '/api/matches?pageSize=500'
expect_status 200
[ "$(json_get "j['pageSize']")" = '50' ] || fail "expected pageSize capped at 50; body: $BODY"
request GET '/api/matches?page=0'
expect_status 400
expect_body '"error"'
ok

STEP='leaderboard aggregates Alex to 2 matches / 2 wins'
request GET /api/leaderboard
expect_status 200
ALEX_STATS="$(json_get "[(x['matches_played'], x['wins']) for x in j['leaderboard'] if x['user_id'] == $ALEX_ID]")"
[ "$ALEX_STATS" = '[(2, 2)]' ] || fail "expected [(matches_played, wins)] = [(2, 2)] for Alex, got $ALEX_STATS; body: $BODY"
ok

STEP='player profile matches the leaderboard entry and hides email'
LEADER_ENTRY="$(json_get "[x for x in j['leaderboard'] if x['user_id'] == $ALEX_ID][0]")"
request GET "/api/players/$ALEX_ID"
expect_status 200
[ "$(json_get "j['stats']")" = "$LEADER_ENTRY" ] || fail "profile stats differ from leaderboard entry $LEADER_ENTRY; body: $BODY"
[ "$(json_get "len(j['recent_matches'])")" = '2' ] || fail "expected 2 recent matches; body: $BODY"
[ "$(json_get "j['most_frequent_partner']['matches_played']")" = '1' ] || fail "expected a partner with 1 match; body: $BODY"
if printf '%s' "$BODY" | grep -qi -e 'email' -e 'password' -e 'alex@e2e.test'; then
  fail "profile leaks email or password; body: $BODY"
fi
ok

STEP='player profile rejects an invalid id with 400 and an unknown id with 404'
request GET /api/players/abc
expect_status 400
expect_body '"Invalid player id"'
request GET /api/players/999999
expect_status 404
expect_body '"Player not found"'
ok

STEP='player profile page renders with the player name in the title and the scoreboard links to it'
request GET "/players/$ALEX_ID"
expect_status 200
expect_body 'Recent matches'
expect_body '<title>Alex | Padel Tracker</title>'
request GET /scoreboard
expect_status 200
expect_body "href=\"/players/$ALEX_ID\""
ok

STEP='player profile page redirects to /login?next=<profile> without a session'
PAGE_STATUS="$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' --max-time 15 "$BASE/players/$ALEX_ID")"
EXPECTED_LOCATION="$BASE/login?next=%2Fplayers%2F$ALEX_ID"
case "$PAGE_STATUS" in
  30[0-9]\ "$EXPECTED_LOCATION") ;;
  *) fail "expected a redirect to $EXPECTED_LOCATION, got '$PAGE_STATUS'" ;;
esac
ok

STEP='PATCH /api/matches/[id] lets the creator edit a match and the leaderboard follows'
request GET '/api/matches?page=1&pageSize=1'
expect_status 200
EDIT_ID="$(json_get "j['matches'][0]['id']")"
request PATCH "/api/matches/$EDIT_ID" "{\"team1_player1\":{\"userId\":$ALEX_ID},\"team1_player2\":{\"userId\":$CARA_ID},\"team2_player1\":{\"userId\":$BOB_ID},\"team2_player2\":{\"userId\":$DANA_ID},\"team1_sets\":0,\"team2_sets\":2}"
expect_status 200
expect_body '"Match updated"'
request GET /api/leaderboard
expect_status 200
ALEX_STATS="$(json_get "[(x['matches_played'], x['wins']) for x in j['leaderboard'] if x['user_id'] == $ALEX_ID]")"
[ "$ALEX_STATS" = '[(2, 1)]' ] || fail "expected [(2, 1)] for Alex after the edit, got $ALEX_STATS; body: $BODY"
ok

STEP='PATCH /api/matches/[id] rejects invalid input, an invalid id and an unknown id'
request PATCH "/api/matches/$EDIT_ID" "{\"team1_player1\":{\"userId\":$ALEX_ID},\"team1_player2\":{\"userId\":$ALEX_ID},\"team2_player1\":{\"userId\":$BOB_ID},\"team2_player2\":{\"userId\":$DANA_ID},\"team1_sets\":0,\"team2_sets\":2}"
expect_status 400
expect_body 'different'
request PATCH "/api/matches/$EDIT_ID" '{"team1_player1":"A"}'
expect_status 400
request PATCH /api/matches/abc '{}'
expect_status 400
expect_body '"Invalid match id"'
request PATCH /api/matches/999999 "{\"team1_player1\":{\"userId\":$ALEX_ID},\"team1_player2\":{\"userId\":$CARA_ID},\"team2_player1\":{\"userId\":$BOB_ID},\"team2_player2\":{\"userId\":$DANA_ID},\"team1_sets\":0,\"team2_sets\":2}"
expect_status 404
expect_body '"Match not found"'
ok

STEP='PATCH and DELETE /api/matches/[id] return 401 without a session'
NOAUTH="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X DELETE "$BASE/api/matches/$EDIT_ID")"
[ "$NOAUTH" = '401' ] || fail "expected HTTP 401 for DELETE without a session, got $NOAUTH"
NOAUTH="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X PATCH -H 'Content-Type: application/json' -d '{}' "$BASE/api/matches/$EDIT_ID")"
[ "$NOAUTH" = '401' ] || fail "expected HTTP 401 for PATCH without a session, got $NOAUTH"
ok

STEP='PATCH and DELETE /api/matches/[id] return 403 for another user'
# A second user, authenticated with the bearer token from the login response.
curl -s -o /dev/null -H 'Content-Type: application/json' --max-time 15 \
  -d '{"username":"Eve","email":"eve@e2e.test","password":"password123"}' "$BASE/api/auth/register"
EVE_TOKEN="$(curl -s -H 'Content-Type: application/json' --max-time 15 \
  -d '{"email":"eve@e2e.test","password":"password123"}' "$BASE/api/auth/login" \
  | python3 -c "import sys,json; print(json.load(sys.stdin)['token'])")" || fail 'could not log in as Eve'
OTHER="$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $EVE_TOKEN" --max-time 15 \
  -X DELETE "$BASE/api/matches/$EDIT_ID")"
[ "$OTHER" = '403' ] || fail "expected HTTP 403 for DELETE by another user, got $OTHER"
OTHER="$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $EVE_TOKEN" --max-time 15 \
  -X PATCH -H 'Content-Type: application/json' \
  -d "{\"team1_player1\":{\"userId\":$ALEX_ID},\"team1_player2\":{\"userId\":$CARA_ID},\"team2_player1\":{\"userId\":$BOB_ID},\"team2_player2\":{\"userId\":$DANA_ID},\"team1_sets\":5,\"team2_sets\":0}" \
  "$BASE/api/matches/$EDIT_ID")"
[ "$OTHER" = '403' ] || fail "expected HTTP 403 for PATCH by another user, got $OTHER"
ok

STEP='DELETE /api/matches/[id] lets the creator delete a match and the leaderboard follows'
request DELETE "/api/matches/$EDIT_ID"
expect_status 200
expect_body '"Match deleted"'
request DELETE "/api/matches/$EDIT_ID"
expect_status 404
request GET /api/leaderboard
expect_status 200
ALEX_STATS="$(json_get "[(x['matches_played'], x['wins']) for x in j['leaderboard'] if x['user_id'] == $ALEX_ID]")"
[ "$ALEX_STATS" = '[(1, 1)]' ] || fail "expected [(1, 1)] for Alex after the delete, got $ALEX_STATS; body: $BODY"
request GET /api/matches
expect_status 200
[ "$(json_get "j['total']")" = '1' ] || fail "expected 1 match left; body: $BODY"
ok

STEP='match history page shows edit and delete controls to the creator'
request GET /matches
expect_status 200
expect_body '>Edit</button>'
expect_body '>Delete</button>'
ok

STEP='ALEX resolves to the same user id'
request POST /api/users '{"username":"ALEX"}'
expect_status 200
[ "$(json_get "j['id']")" = "$ALEX_ID" ] || fail "ALEX resolved to a different id than Alex ($ALEX_ID); body: $BODY"
ok

STEP='POST /api/users rejects a body that is not a JSON object with 400'
request POST /api/users 'not json'
expect_status 400
expect_body '"Invalid JSON body"'
request POST /api/users 'null'
expect_status 400
expect_body '"Invalid JSON body"'
ok

STEP='POST /api/matches with the same Idempotency-Key records one match'
MATCH_JSON="{\"team1_player1\":{\"userId\":$ALEX_ID},\"team1_player2\":{\"userId\":$BOB_ID},\"team2_player1\":{\"userId\":$CARA_ID},\"team2_player2\":{\"userId\":$DANA_ID},\"team1_sets\":1,\"team2_sets\":1}"
KEYED_URL="$BASE/api/matches"
keyed_post() {
  local out
  out="$(curl -s -b "$COOKIE_JAR" -X POST -H 'Content-Type: application/json' -H "Idempotency-Key: $1" \
    -d "$MATCH_JSON" -w '\n%{http_code}' --max-time 15 "$KEYED_URL")" || fail "POST /api/matches: no response (curl exit $?)"
  STATUS="${out##*$'\n'}"
  BODY="${out%$'\n'*}"
}
request GET /api/matches
TOTAL_BEFORE="$(json_get "j['total']")"
keyed_post 'e2e-watch-1'
expect_status 201
KEYED_ID="$(json_get "j['matchId']")"
keyed_post 'e2e-watch-1'
expect_status 200
expect_body '"Match already recorded"'
[ "$(json_get "j['matchId']")" = "$KEYED_ID" ] || fail "retry returned another match than $KEYED_ID; body: $BODY"
request POST /api/matches "${MATCH_JSON%\}},\"client_id\":\"e2e-watch-1\"}"
expect_status 200
[ "$(json_get "j['matchId']")" = "$KEYED_ID" ] || fail "client_id retry returned another match than $KEYED_ID; body: $BODY"
request GET /api/matches
[ "$(json_get "j['total']")" = "$((TOTAL_BEFORE + 1))" ] || fail "expected one new match; body: $BODY"
keyed_post "$(printf 'k%.0s' $(seq 1 65))"
expect_status 400
expect_body '64 characters'
ok

STEP='GET /api/watch/summary returns a compact standing under 2 KB'
request GET /api/watch/summary
expect_status 200
SUMMARY_BYTES="$(printf '%s' "$BODY" | wc -c | tr -d ' ')"
[ "$SUMMARY_BYTES" -lt 2048 ] || fail "summary is $SUMMARY_BYTES bytes; body: $BODY"
[ "$(json_get "sorted(j['me'].keys())")" = "['draws', 'losses', 'played', 'points', 'rank', 'wins']" ] \
  || fail "unexpected me fields; body: $BODY"
[ "$(json_get "j['me']['played']")" = '2' ] || fail "expected 2 matches played for Alex; body: $BODY"
[ "$(json_get "len(j['top']) <= 10 and all(sorted(t.keys()) == ['name', 'points', 'rank'] for t in j['top'])")" = 'True' ] \
  || fail "unexpected top list; body: $BODY"
ok

STEP='GET /api/watch/players lists frequent partners and opponents first'
request GET /api/watch/players
expect_status 200
FIRST3="$(json_get "sorted(p['id'] for p in j['players'][:3])")"
EXPECTED3="$(python3 -c "print(sorted([$BOB_ID, $CARA_ID, $DANA_ID]))")"
[ "$FIRST3" = "$EXPECTED3" ] || fail "expected Bob, Cara and Dana first, got $FIRST3; body: $BODY"
[ "$(json_get "len(j['players']) <= 20 and all(p['id'] != $ALEX_ID for p in j['players'])")" = 'True' ] \
  || fail "unexpected player list; body: $BODY"
ok

STEP='watch endpoints, the live-match ones included, return 401 without a session'
for path in /api/watch/summary /api/watch/players /api/watch/live /api/watch/live/1; do
  NOAUTH="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$BASE$path")"
  [ "$NOAUTH" = '401' ] || fail "expected HTTP 401 for GET $path without a session, got $NOAUTH"
done
for path in /api/watch/live /api/watch/live/end; do
  NOAUTH="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X POST -H 'Content-Type: application/json' \
    -d '{"key":"e2e-noauth"}' "$BASE$path")"
  [ "$NOAUTH" = '401' ] || fail "expected HTTP 401 for POST $path without a session, got $NOAUTH"
done
ok

STEP="two accounts' plain \"Guest 1\" are two different players; other accounts' guests stay hidden (#155)"
request POST /api/matches "{\"team1_player1\":{\"userId\":$ALEX_ID},\"team1_player2\":\"Guest 1\",\"team2_player1\":{\"userId\":$BOB_ID},\"team2_player2\":{\"userId\":$CARA_ID},\"team1_sets\":2,\"team2_sets\":0}"
expect_status 201
ALEX_GUEST1="$(json_get "j['players'][1]['id']")"
[ "$(json_get "j['players'][1]['username']")" = 'Guest 1' ] || fail "expected Alex's Guest 1; body: $BODY"
eve_post_match() {
  local out
  out="$(curl -s -X POST -H "Authorization: Bearer $EVE_TOKEN" -H 'Content-Type: application/json' \
    -d "$1" -w '\n%{http_code}' --max-time 15 "$BASE/api/matches")" || fail "POST /api/matches as Eve: no response (curl exit $?)"
  STATUS="${out##*$'\n'}"
  BODY="${out%$'\n'*}"
}
eve_post_match "{\"team1_player1\":{\"userId\":$ALEX_ID},\"team1_player2\":\"guest 1\",\"team2_player1\":\"Guest 2\",\"team2_player2\":\"Guest 3\",\"team1_sets\":0,\"team2_sets\":2}"
expect_status 201
EVE_GUEST1="$(json_get "j['players'][1]['id']")"
[ "$EVE_GUEST1" != "$ALEX_GUEST1" ] || fail "Eve's Guest 1 is Alex's Guest 1 ($ALEX_GUEST1); body: $BODY"
# Alex's guest Bob cannot be picked by id from Eve's account.
eve_post_match "{\"team1_player1\":{\"userId\":$ALEX_ID},\"team1_player2\":{\"userId\":$BOB_ID},\"team2_player1\":\"Guest 2\",\"team2_player2\":\"Guest 3\",\"team1_sets\":0,\"team2_sets\":2}"
expect_status 400
request GET /api/leaderboard
expect_status 200
GUEST1_ROWS="$(json_get "sorted((e['user_id'], e['matches_played']) for e in j['leaderboard'] if e['player_name'].lower() == 'guest 1')")"
[ "$GUEST1_ROWS" = "$(python3 -c "print(sorted([($ALEX_GUEST1, 1), ($EVE_GUEST1, 1)]))")" ] \
  || fail "expected two \"Guest 1\" rows (any case) with one match each, got $GUEST1_ROWS; body: $BODY"
EVE_SEARCH="$(curl -s -H "Authorization: Bearer $EVE_TOKEN" --max-time 15 "$BASE/api/users?q=guest")"
printf '%s' "$EVE_SEARCH" | python3 -c "import sys,json; ids=[u['id'] for u in json.load(sys.stdin)['users']]; sys.exit(0 if $EVE_GUEST1 in ids and $ALEX_GUEST1 not in ids else 1)" \
  || fail "Eve's search should list her Guest 1 only; body: $EVE_SEARCH"
# Guest addresses are reserved, so nobody can squat Alex's guest email (#179).
request POST /api/auth/register "{\"username\":\"Squatter\",\"email\":\"guest+$ALEX_ID+guest-2@Players.Local\",\"password\":\"password123\"}"
expect_status 400
expect_body 'reserved for guest players'
ok

STEP='device pairing: code, pending, approve, token once'
request POST /api/device/code
expect_status 200
[ "$(json_get "(j['verification_path'], j['expires_in'], j['interval'], len(j['user_code']))")" = "('/link', 600, 5, 6)" ] \
  || fail "unexpected pairing response; body: $BODY"
DEVICE_CODE="$(json_get "j['device_code']")"
USER_CODE="$(json_get "j['user_code']")"
request POST /api/device/token "{\"device_code\":\"$DEVICE_CODE\"}"
expect_status 428
expect_body '"authorization_pending"'
# Polling again before `interval` (5 s, less 1 s of grace) has passed: RFC 8628 slow_down.
request POST /api/device/token "{\"device_code\":\"$DEVICE_CODE\"}"
expect_status 400
expect_body '"slow_down"'
NOAUTH="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -H 'Content-Type: application/json' \
  -d "{\"user_code\":\"$USER_CODE\"}" "$BASE/api/device/approve")"
[ "$NOAUTH" = '401' ] || fail "expected HTTP 401 for approve without a session, got $NOAUTH"
request POST /api/device/approve '{"user_code":"ZZZZZY"}'
expect_status 404
request POST /api/device/approve "{\"user_code\":\"$USER_CODE\"}"
expect_status 200
# Wait out the poll interval, as the watch does, before polling again.
sleep 4
request POST /api/device/token "{\"device_code\":\"$DEVICE_CODE\"}"
expect_status 200
[ "$(json_get "j['username']")" = 'Alex' ] || fail "device token is not Alex's; body: $BODY"
DEVICE_TOKEN="$(json_get "j['token']")"
request POST /api/device/token "{\"device_code\":\"$DEVICE_CODE\"}"
expect_status 410
ok

STEP='device token authenticates /api/me and POST /api/matches'
ME="$(curl -s --max-time 15 -H "Authorization: Bearer $DEVICE_TOKEN" "$BASE/api/me")"
printf '%s' "$ME" | grep -q "\"userId\":$ALEX_ID" || fail "device token not accepted by /api/me; body: $ME"
REC="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -H "Authorization: Bearer $DEVICE_TOKEN" \
  -H 'Content-Type: application/json' \
  -d "{\"team1_player1\":{\"userId\":$ALEX_ID},\"team1_player2\":{\"userId\":$BOB_ID},\"team2_player1\":{\"userId\":$CARA_ID},\"team2_player2\":{\"userId\":$DANA_ID},\"team1_sets\":2,\"team2_sets\":1}" \
  "$BASE/api/matches")"
[ "$REC" = '201' ] || fail "expected HTTP 201 for POST /api/matches with the device token, got $REC"
ok

STEP='/link page: login redirect, then pair with a code typed as on the watch'
LINK_ANON="$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' --max-time 15 "$BASE/link")"
case "$LINK_ANON" in
  '307 '*'/login?next=%2Flink') ;;
  *) fail "expected a 307 redirect to /login?next=%2Flink for /link without a session, got: $LINK_ANON" ;;
esac
request GET /link
expect_status 200
expect_body 'Link a watch'
request POST /api/device/code
expect_status 200
LINK_DEVICE_CODE="$(json_get "j['device_code']")"
LINK_USER_CODE="$(json_get "j['user_code']")"
# Typed in lower case with a dash, as a user might copy it from the watch.
LINK_TYPED="$(printf '%s' "$LINK_USER_CODE" | tr 'A-Z' 'a-z' | sed 's/^\(...\)/\1-/')"
request POST /api/device/approve "{\"user_code\":\"$LINK_TYPED\"}"
expect_status 200
request POST /api/device/approve "{\"user_code\":\"$LINK_USER_CODE\"}"
expect_status 409
request POST /api/device/token "{\"device_code\":\"$LINK_DEVICE_CODE\"}"
expect_status 200
[ "$(json_get "j['username']")" = 'Alex' ] || fail "device token is not Alex's; body: $BODY"
ok

STEP='GET /api/devices lists the paired devices; device tokens and other users cannot manage them'
LINK_DEVICE_TOKEN="$(json_get "j['token']")"
request GET /api/devices
expect_status 200
[ "$(json_get "len(j['devices'])")" = '2' ] || fail "expected Alex's 2 paired devices; body: $BODY"
[ "$(json_get "sorted(j['devices'][0].keys())")" = "['created_at', 'expires_at', 'id', 'last_seen_at']" ] \
  || fail "unexpected device fields; body: $BODY"
# The token's jti is the id of its device.
DEVICE_ID="$(printf '%s' "$DEVICE_TOKEN" | python3 -c "import sys,json,base64; p=sys.stdin.read().split('.')[1]; print(json.loads(base64.urlsafe_b64decode(p + '=' * (-len(p) % 4)))['jti'])")"
[ "$(json_get "any(d['id'] == '$DEVICE_ID' for d in j['devices'])")" = 'True' ] \
  || fail "device $DEVICE_ID is not listed; body: $BODY"
DEV_LIST="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -H "Authorization: Bearer $DEVICE_TOKEN" "$BASE/api/devices")"
[ "$DEV_LIST" = '403' ] || fail "expected HTTP 403 for GET /api/devices with a device token, got $DEV_LIST"
NOAUTH="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$BASE/api/devices")"
[ "$NOAUTH" = '401' ] || fail "expected HTTP 401 for GET /api/devices without a session, got $NOAUTH"
ANA_TOKEN="$(curl -s --max-time 15 -H 'Content-Type: application/json' \
  -d '{"email":"ana@e2e.test","password":"password123"}' "$BASE/api/auth/login" \
  | python3 -c "import sys,json; print(json.load(sys.stdin)['token'])")" || fail 'could not log in as Ana'
ANA_LIST="$(curl -s --max-time 15 -H "Authorization: Bearer $ANA_TOKEN" "$BASE/api/devices")"
[ "$ANA_LIST" = '{"devices":[]}' ] || fail "Ana should see no devices; body: $ANA_LIST"
ANA_DEL="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X DELETE -H "Authorization: Bearer $ANA_TOKEN" \
  "$BASE/api/devices/$DEVICE_ID")"
[ "$ANA_DEL" = '404' ] || fail "expected HTTP 404 when Ana revokes Alex's device, got $ANA_DEL"
ok

STEP='DELETE /api/devices/[id] revokes one device; the others and the session keep working'
request DELETE "/api/devices/$DEVICE_ID"
expect_status 200
expect_body '"Device revoked"'
ME_STATUS="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -H "Authorization: Bearer $DEVICE_TOKEN" "$BASE/api/me")"
[ "$ME_STATUS" = '401' ] || fail "expected HTTP 401 for /api/me with the revoked device token, got $ME_STATUS"
SUM_STATUS="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -H "Authorization: Bearer $DEVICE_TOKEN" "$BASE/api/watch/summary")"
[ "$SUM_STATUS" = '401' ] || fail "expected HTTP 401 for /api/watch/summary with the revoked device token, got $SUM_STATUS"
ME="$(curl -s --max-time 15 -H "Authorization: Bearer $LINK_DEVICE_TOKEN" "$BASE/api/me")"
printf '%s' "$ME" | grep -q "\"userId\":$ALEX_ID" || fail "the other device token stopped working; body: $ME"
request GET /api/me
expect_body "\"userId\":$ALEX_ID"
request GET /api/devices
[ "$(json_get "len(j['devices'])")" = '1' ] || fail "expected 1 device left; body: $BODY"
[ "$(json_get "j['devices'][0]['last_seen_at'] is not None")" = 'True' ] || fail "last_seen_at not recorded; body: $BODY"
request DELETE "/api/devices/$DEVICE_ID"
expect_status 404
ok

# --- live matches (#189, #190) ---------------------------------------------
# Alex's remaining linked watch ($LINK_DEVICE_TOKEN) scores; Ana is his
# partner, Eve and the guest "Gus" are the opponents, and Finn plays no part.

# bearer TOKEN METHOD PATH [JSON_BODY] -> sets STATUS and BODY, without the cookie jar
bearer() {
  local token="$1" method="$2" path="$3" data="${4:-}" out
  local args=(-s -H "Authorization: Bearer $token" -X "$method" -w '\n%{http_code}' --max-time 15)
  if [ -n "$data" ]; then
    args+=(-H 'Content-Type: application/json' -d "$data")
  fi
  out="$(curl "${args[@]}" "$BASE$path")" || fail "$method $path: no response from server (curl exit $?)"
  STATUS="${out##*$'\n'}"
  BODY="${out%$'\n'*}"
}

# pair_watch SESSION_TOKEN -> links a new watch to that user and sets PAIRED_TOKEN
pair_watch() {
  request POST /api/device/code
  expect_status 200
  local device_code user_code
  device_code="$(json_get "j['device_code']")"
  user_code="$(json_get "j['user_code']")"
  bearer "$1" POST /api/device/approve "{\"user_code\":\"$user_code\"}"
  expect_status 200
  request POST /api/device/token "{\"device_code\":\"$device_code\"}"
  expect_status 200
  PAIRED_TOKEN="$(json_get "j['token']")"
}

# live_state POINTS GAMES SETS SERVER -> the state object of POST /api/watch/live
live_state() {
  printf '{"points":%s,"games":%s,"sets":%s,"server":%s,"tieBreak":false,"finished":false}' "$1" "$2" "$3" "$4"
}

STEP='live match setup: partner Ana and outsider Finn link a watch'
bearer "$ANA_TOKEN" GET /api/me
ANA_ID="$(json_get "j['user']['userId']")"
bearer "$EVE_TOKEN" GET /api/me
EVE_ID="$(json_get "j['user']['userId']")"
curl -s -o /dev/null -H 'Content-Type: application/json' --max-time 15 \
  -d '{"username":"Finn","email":"finn@e2e.test","password":"password123"}' "$BASE/api/auth/register"
FINN_TOKEN="$(curl -s -H 'Content-Type: application/json' --max-time 15 \
  -d '{"email":"finn@e2e.test","password":"password123"}' "$BASE/api/auth/login" \
  | python3 -c "import sys,json; print(json.load(sys.stdin)['token'])")" || fail 'could not log in as Finn'
pair_watch "$ANA_TOKEN"
ANA_WATCH="$PAIRED_TOKEN"
pair_watch "$FINN_TOKEN"
FINN_WATCH="$PAIRED_TOKEN"
ok

STEP='POST /api/watch/live: the scorer'"'"'s watch starts a live match with Ana as partner'
LIVE_KEY='e2e-live-0001'
LIVE_PLAYERS="{\"partner\":{\"userId\":$ANA_ID},\"opponent1\":{\"userId\":$EVE_ID},\"opponent2\":\"Gus\"}"
bearer "$LINK_DEVICE_TOKEN" POST /api/watch/live \
  "{\"key\":\"$LIVE_KEY\",\"players\":$LIVE_PLAYERS,\"state\":$(live_state '["15","0"]' '[1,0]' '[0,0]' 1)}"
expect_status 200
LIVE_ID="$(json_get "j['id']")"
ok

STEP='GET /api/watch/live: the partner'"'"'s linked watch lists the match and reads it with myTeam 1'
bearer "$ANA_WATCH" GET /api/watch/live
expect_status 200
[ "$(json_get "j['matches']")" = "[{'id': $LIVE_ID, 'scorer': 'Alex'}]" ] \
  || fail "expected Alex's live match $LIVE_ID in Ana's list; body: $BODY"
bearer "$ANA_WATCH" GET "/api/watch/live/$LIVE_ID"
expect_status 200
[ "$(json_get "(j['myTeam'], j['names'], j['points'], j['games'], j['sets'], j['server'], j['tieBreak'], j['finished'], j['updatedAt'] > 0)")" \
  = "(1, [['Alex', 'Ana'], ['Eve', 'Gus']], ['15', '0'], [1, 0], [0, 0], 1, False, False, True)" ] \
  || fail "unexpected live score for the partner; body: $BODY"
ok

STEP='GET /api/watch/live/{id}: an opponent reads the match with myTeam 2'
bearer "$EVE_TOKEN" GET "/api/watch/live/$LIVE_ID"
expect_status 200
[ "$(json_get "(j['myTeam'], j['names'], j['points'])")" = "(2, [['Alex', 'Ana'], ['Eve', 'Gus']], ['15', '0'])" ] \
  || fail "unexpected live score for the opponent; body: $BODY"
ok

STEP='GET /api/watch/live: a user not in the match gets an empty list and 404'
bearer "$FINN_WATCH" GET /api/watch/live
expect_status 200
[ "$BODY" = '{"matches":[]}' ] || fail "Finn should see no live matches; body: $BODY"
bearer "$FINN_WATCH" GET "/api/watch/live/$LIVE_ID"
expect_status 404
expect_body '"Live match not found"'
ok

STEP='POST /api/watch/live: the scorer updates the score and the reader sees it'
bearer "$LINK_DEVICE_TOKEN" POST /api/watch/live \
  "{\"key\":\"$LIVE_KEY\",\"players\":$LIVE_PLAYERS,\"state\":$(live_state '["AD","40"]' '[5,4]' '[1,0]' 2)}"
expect_status 200
[ "$(json_get "j['id']")" = "$LIVE_ID" ] || fail "the update created another live match than $LIVE_ID; body: $BODY"
bearer "$ANA_WATCH" GET "/api/watch/live/$LIVE_ID"
expect_status 200
[ "$(json_get "(j['points'], j['games'], j['sets'], j['server'])")" = "(['AD', '40'], [5, 4], [1, 0], 2)" ] \
  || fail "the reader does not see the updated score; body: $BODY"
ok

STEP='POST /api/watch/live/end: the scorer ends the match; the list is empty and the score 404'
bearer "$LINK_DEVICE_TOKEN" POST /api/watch/live/end "{\"key\":\"$LIVE_KEY\"}"
expect_status 200
expect_body '"ok":true'
bearer "$ANA_WATCH" GET /api/watch/live
expect_status 200
[ "$BODY" = '{"matches":[]}' ] || fail "the ended match is still listed; body: $BODY"
bearer "$ANA_WATCH" GET "/api/watch/live/$LIVE_ID"
expect_status 404
bearer "$EVE_TOKEN" GET "/api/watch/live/$LIVE_ID"
expect_status 404
ok

STEP='POST /api/matches with the live key as Idempotency-Key removes the live match'
LIVE_KEY='e2e-live-0002'
bearer "$LINK_DEVICE_TOKEN" POST /api/watch/live \
  "{\"key\":\"$LIVE_KEY\",\"players\":$LIVE_PLAYERS,\"state\":$(live_state '["0","0"]' '[6,3]' '[2,0]' 1)}"
expect_status 200
LIVE_ID="$(json_get "j['id']")"
bearer "$ANA_WATCH" GET /api/watch/live
[ "$(json_get "[m['id'] for m in j['matches']]")" = "[$LIVE_ID]" ] || fail "the second live match is not listed; body: $BODY"
FINAL="$(curl -s -w '\n%{http_code}' --max-time 15 -X POST -H "Authorization: Bearer $LINK_DEVICE_TOKEN" \
  -H 'Content-Type: application/json' -H "Idempotency-Key: $LIVE_KEY" \
  -d "{\"team1_player1\":{\"userId\":$ALEX_ID},\"team1_player2\":{\"userId\":$ANA_ID},\"team2_player1\":{\"userId\":$EVE_ID},\"team2_player2\":\"Gus\",\"team1_sets\":2,\"team2_sets\":0}" \
  "$BASE/api/matches")" || fail 'POST /api/matches: no response from server'
STATUS="${FINAL##*$'\n'}"
BODY="${FINAL%$'\n'*}"
expect_status 201
bearer "$ANA_WATCH" GET /api/watch/live
expect_status 200
[ "$BODY" = '{"matches":[]}' ] || fail "the saved match is still listed as live; body: $BODY"
bearer "$ANA_WATCH" GET "/api/watch/live/$LIVE_ID"
expect_status 404
# A late score update with the saved key is refused and does not bring it back.
bearer "$LINK_DEVICE_TOKEN" POST /api/watch/live \
  "{\"key\":\"$LIVE_KEY\",\"players\":$LIVE_PLAYERS,\"state\":$(live_state '["0","0"]' '[6,3]' '[2,0]' 1)}"
expect_status 409
bearer "$ANA_WATCH" GET /api/watch/live
[ "$BODY" = '{"matches":[]}' ] || fail "a late update re-created the live match; body: $BODY"
ok

STEP='POST /api/watch/live with the key of an already saved match answers 409 and lists nothing (#205)'
# The match is saved first, with no live row; the atomic upsert must refuse
# to create one for that key.
SAVED_KEY='e2e-live-0003'
FINAL="$(curl -s -w '\n%{http_code}' --max-time 15 -X POST -H "Authorization: Bearer $LINK_DEVICE_TOKEN" \
  -H 'Content-Type: application/json' -H "Idempotency-Key: $SAVED_KEY" \
  -d "{\"team1_player1\":{\"userId\":$ALEX_ID},\"team1_player2\":{\"userId\":$ANA_ID},\"team2_player1\":{\"userId\":$EVE_ID},\"team2_player2\":\"Gus\",\"team1_sets\":2,\"team2_sets\":1}" \
  "$BASE/api/matches")" || fail 'POST /api/matches: no response from server'
STATUS="${FINAL##*$'\n'}"
BODY="${FINAL%$'\n'*}"
expect_status 201
bearer "$LINK_DEVICE_TOKEN" POST /api/watch/live \
  "{\"key\":\"$SAVED_KEY\",\"players\":$LIVE_PLAYERS,\"state\":$(live_state '["30","15"]' '[2,1]' '[0,0]' 1)}"
expect_status 409
[ "$BODY" = '{"error":"Match already saved"}' ] || fail "unexpected 409 body; body: $BODY"
bearer "$ANA_WATCH" GET /api/watch/live
expect_status 200
[ "$BODY" = '{"matches":[]}' ] || fail "the refused update created a live match; body: $BODY"
ok

STEP='pairing code limit keys on the right-most X-Forwarded-For entry, not a forged left-most one'
# TRUSTED_PROXY_HOPS=1: the entry a proxy would append is the key.
# Ten codes with ten different forged left-most entries use up 192.0.2.80's limit.
for i in 1 2 3 4 5 6 7 8 9 10; do
  CODE_STATUS="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X POST \
    -H "X-Forwarded-For: 198.51.100.$i, 192.0.2.80" "$BASE/api/device/code")"
  [ "$CODE_STATUS" = '200' ] || fail "expected HTTP 200 for pairing code $i, got $CODE_STATUS"
done
CODE_STATUS="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X POST \
  -H 'X-Forwarded-For: 203.0.113.11, 192.0.2.80' "$BASE/api/device/code")"
[ "$CODE_STATUS" = '429' ] || fail "expected HTTP 429 for an 11th code behind a forged entry, got $CODE_STATUS"
CODE_STATUS="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X POST \
  -H 'X-Forwarded-For: 192.0.2.80, 192.0.2.81' "$BASE/api/device/code")"
[ "$CODE_STATUS" = '200' ] || fail "expected HTTP 200 for another client, got $CODE_STATUS"
ok

STEP='pairing code limit keys an IPv6 client on its /64'
# Ten codes from ten addresses in 2001:db8:e2e:1::/64 use up that prefix.
for i in 1 2 3 4 5 6 7 8 9 a; do
  CODE_STATUS="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X POST \
    -H "X-Forwarded-For: 2001:db8:e2e:1::$i" "$BASE/api/device/code")"
  [ "$CODE_STATUS" = '200' ] || fail "expected HTTP 200 for IPv6 pairing code $i, got $CODE_STATUS"
done
CODE_STATUS="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X POST \
  -H 'X-Forwarded-For: 2001:DB8:E2E:1:ffff::1' "$BASE/api/device/code")"
[ "$CODE_STATUS" = '429' ] || fail "expected HTTP 429 for another address in the same /64, got $CODE_STATUS"
CODE_STATUS="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X POST \
  -H 'X-Forwarded-For: 2001:db8:e2e:2::1' "$BASE/api/device/code")"
[ "$CODE_STATUS" = '200' ] || fail "expected HTTP 200 for another /64, got $CODE_STATUS"
ok

STEP='CORS preflight allows the configured origin'
HDRS="$(curl -s -o /dev/null -D - -X OPTIONS -H "Origin: $ALLOWED_ORIGIN" \
  -H 'Access-Control-Request-Method: POST' "$BASE/api/matches" | tr -d '\r')"
printf '%s' "$HDRS" | grep -qi "^access-control-allow-origin: $ALLOWED_ORIGIN\$" \
  || fail "no Access-Control-Allow-Origin for $ALLOWED_ORIGIN (ALLOWED_ORIGINS=$ALLOWED_ORIGINS); headers: $HDRS"
ok

STEP='CORS preflight allows the Idempotency-Key header'
HDRS="$(curl -s -o /dev/null -D - -X OPTIONS -H "Origin: $ALLOWED_ORIGIN" \
  -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: content-type, idempotency-key' "$BASE/api/matches" | tr -d '\r')"
printf '%s' "$HDRS" | grep -i '^access-control-allow-headers:' | grep -qi 'idempotency-key' \
  || fail "Access-Control-Allow-Headers does not list Idempotency-Key for $ALLOWED_ORIGIN; headers: $HDRS"
ok

STEP='CORS preflight ignores other origins'
HDRS="$(curl -s -o /dev/null -D - -X OPTIONS -H 'Origin: http://evil.example' \
  -H 'Access-Control-Request-Method: POST' "$BASE/api/matches" | tr -d '\r')"
if printf '%s' "$HDRS" | grep -qi '^access-control-allow-origin:'; then
  fail "disallowed origin got CORS headers; headers: $HDRS"
fi
ok

STEP='done'
echo ''
echo 'HTTP e2e passed'
