#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB="$ROOT/data/e2e-padel.db"
PORT=3456
BASE="http://127.0.0.1:$PORT"

rm -f "$DB"
export TURSO_DATABASE_URL="file:$DB"
# next start runs in production mode, which requires a secret of at least 32 characters.
export JWT_SECRET="e2e-test-secret-0123456789abcdef0123456789"

cd "$ROOT"
npm run start -- -p "$PORT" >/tmp/padel-e2e-server.log 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null || true' EXIT

# Wait for server
for i in $(seq 1 40); do
  if curl -sf "$BASE/api/me" >/dev/null 2>&1; then break; fi
  sleep 0.25
done

assert() {
  local cond="$1" msg="$2"
  if ! eval "$cond"; then
    echo "FAIL: $msg"
    exit 1
  fi
  echo "OK: $msg"
}

COOKIE_JAR=$(mktemp)

# Register
REG=$(curl -s -c "$COOKIE_JAR" -X POST "$BASE/api/auth/register" \
  -H 'Content-Type: application/json' \
  -d '{"username":"Alex","email":"alex@e2e.test","password":"password123"}')
echo "$REG" | grep -q '"userId"' || { echo "register failed: $REG"; exit 1; }
assert "true" "register Alex"

# Search users
USERS=$(curl -s -b "$COOKIE_JAR" "$BASE/api/users?q=Ale")
echo "$USERS" | grep -q '"Alex"' || { echo "search failed: $USERS"; exit 1; }
assert "true" "search returns Alex"

# Create guest via POST /api/users
BOB=$(curl -s -b "$COOKIE_JAR" -X POST "$BASE/api/users" \
  -H 'Content-Type: application/json' \
  -d '{"username":"Bob"}')
echo "$BOB" | grep -q '"created":true' || { echo "create Bob failed: $BOB"; exit 1; }
BOB_ID=$(echo "$BOB" | python3 -c "import sys,json; print(json.load(sys.stdin)['id'])")

# Reuse Bob case-insensitive
BOB2=$(curl -s -b "$COOKIE_JAR" -X POST "$BASE/api/users" \
  -H 'Content-Type: application/json' \
  -d '{"username":"bob"}')
echo "$BOB2" | grep -q '"created":false' || { echo "reuse Bob failed: $BOB2"; exit 1; }
assert "true" "case-insensitive guest reuse"

# Create Cara + Dana
CARA=$(curl -s -b "$COOKIE_JAR" -X POST "$BASE/api/users" -H 'Content-Type: application/json' -d '{"username":"Cara"}')
DANA=$(curl -s -b "$COOKIE_JAR" -X POST "$BASE/api/users" -H 'Content-Type: application/json' -d '{"username":"Dana"}')
ALEX_ID=$(echo "$REG" | python3 -c "import sys,json; print(json.load(sys.stdin)['userId'])")
CARA_ID=$(echo "$CARA" | python3 -c "import sys,json; print(json.load(sys.stdin)['id'])")
DANA_ID=$(echo "$DANA" | python3 -c "import sys,json; print(json.load(sys.stdin)['id'])")

# Record match with mix of userId + new username
MATCH=$(curl -s -b "$COOKIE_JAR" -X POST "$BASE/api/matches" \
  -H 'Content-Type: application/json' \
  -d "{\"team1_player1\":{\"userId\":$ALEX_ID},\"team1_player2\":{\"userId\":$BOB_ID},\"team2_player1\":{\"userId\":$CARA_ID},\"team2_player2\":{\"username\":\"Dana\"},\"team1_sets\":2,\"team2_sets\":1}")
echo "$MATCH" | grep -q '"matchId"' || { echo "match failed: $MATCH"; exit 1; }
assert "true" "record match with linked players"

# Duplicate players rejected
DUP=$(curl -s -b "$COOKIE_JAR" -X POST "$BASE/api/matches" \
  -H 'Content-Type: application/json' \
  -d "{\"team1_player1\":{\"userId\":$ALEX_ID},\"team1_player2\":{\"userId\":$ALEX_ID},\"team2_player1\":{\"userId\":$CARA_ID},\"team2_player2\":{\"userId\":$DANA_ID},\"team1_sets\":1,\"team2_sets\":0}")
echo "$DUP" | grep -qi 'different' || { echo "dup should fail: $DUP"; exit 1; }
assert "true" "reject duplicate players"

# Second match — Alex wins aggregate
MATCH2=$(curl -s -b "$COOKIE_JAR" -X POST "$BASE/api/matches" \
  -H 'Content-Type: application/json' \
  -d "{\"team1_player1\":{\"userId\":$ALEX_ID},\"team1_player2\":{\"userId\":$CARA_ID},\"team2_player1\":{\"userId\":$BOB_ID},\"team2_player2\":{\"userId\":$DANA_ID},\"team1_sets\":2,\"team2_sets\":0}")
echo "$MATCH2" | grep -q '"matchId"' || { echo "match2 failed: $MATCH2"; exit 1; }

LB=$(curl -s -b "$COOKIE_JAR" "$BASE/api/leaderboard")
ALEX_MATCHES=$(echo "$LB" | python3 -c "
import sys,json
lb=json.load(sys.stdin)['leaderboard']
alex=next(x for x in lb if x['user_id']==$ALEX_ID)
assert alex['matches_played']==2, alex
assert alex['wins']==2, alex
print(alex['matches_played'])
")
assert "[ \"$ALEX_MATCHES\" = \"2\" ]" "Alex aggregated to 2 matches / 2 wins"

# Typo-safe: creating 'alex' again does not fork identity
ALEX_RE=$(curl -s -b "$COOKIE_JAR" -X POST "$BASE/api/users" -H 'Content-Type: application/json' -d '{"username":"ALEX"}')
RE_ID=$(echo "$ALEX_RE" | python3 -c "import sys,json; print(json.load(sys.stdin)['id'])")
assert "[ \"$RE_ID\" = \"$ALEX_ID\" ]" "ALEX resolves to same user id"

echo ""
echo "✅ HTTP e2e passed"
rm -f "$COOKIE_JAR"
