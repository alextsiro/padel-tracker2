# Padel Tracker

Padel Tracker records doubles padel matches between friends and keeps a leaderboard. Players register an account, log in, and enter match results (four players and the sets each team won). Players who have no account can be added by username as guest profiles. A guest belongs to the account that created it, so two accounts that each add "Guest 1" get two different guests. Within one account, guest names that differ only in case, spacing or punctuation are the same guest: "Ann Lee", "Ann-Lee", "ann  lee" and "Ann_Lee" are one guest, kept under the name it was first entered with. A name sent by the watch always means a guest of the recording account; a name typed in the web form first matches a registered account with that username and only otherwise means such a guest. Another account entering the same names gets its own guest.

It is a Next.js 16 (App Router) app written in TypeScript, storing data with libSQL in a local SQLite file or a Turso database.

## Quick start

Requires Node.js 22.22.2 or later (the exact range is the `engines` field in `package.json`; see [INSTRUCTIONS.md](docs/agents/INSTRUCTIONS.md#setup)).

```bash
npm ci
npm run dev
```

Open http://localhost:3000. With no configuration the app stores its data in `data/padel.db`. The `data/` folder and the database file are created on the first request. The folder is ignored by git.

Setup, all commands and the environment variables are documented in [docs/agents/INSTRUCTIONS.md](docs/agents/INSTRUCTIONS.md). Check there rather than relying on a copy here. Production deployment on Turso, importing an existing SQLite database, and backup and restore are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). Production runs on Vercel and deploys every push to `main` ([Deploying on Vercel](docs/DEPLOYMENT.md#deploying-on-vercel)); the checks before tagging a release are in [docs/RELEASE.md](docs/RELEASE.md).

## Garmin watch app

A Garmin Connect IQ watch app in `garmin/` scores matches on the wrist and saves them to your account; while a match is scored, the other players with a linked watch can follow it read only (**Live match**). How to install it, link it through `/link`, score, sync offline matches and troubleshoot, plus the Connect IQ Store checklist, are in [docs/GARMIN.md](docs/GARMIN.md). Real watches only reach a server on HTTPS, so the app must be deployed first.

Common commands:

| Command | What it does |
|---|---|
| `npm run dev` | Development server on port 3000 |
| `npm test` | Unit and integration tests (Vitest) |
| `npm run test:coverage` | Tests with the 70% coverage gate |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |
| `npm run build` | Production build (`npm run start` serves it). In production set `JWT_SECRET`, see [INSTRUCTIONS.md](docs/agents/INSTRUCTIONS.md) |

On Windows, double-clicking `Start Padel Tracker.bat` in the repository root runs `npm run dev` from that folder and keeps the window open. Run `npm ci` once first.

## Pages

| Path | Access | What it shows |
|---|---|---|
| `/` | Public | Landing page; signed-in users are redirected to `/dashboard` |
| `/register` | Public | Create an account (username of 2 to 40 characters, stored trimmed with inner whitespace collapsed, and with at least 2 visible characters: invisible characters such as zero width spaces do not count towards the minimum; email; password of at least 6 characters). Usernames match regardless of case (for all of Unicode, so "Émile" and "émile" are the same name) and of extra whitespace: such a variant of a registered username is refused, and registering with a variant of the username of a guest profile from before guests belonged to an account claims that profile and its matches. Guests that belong to an account are never claimed and never block a username. Such an older guest that several accounts played with is shared and cannot be claimed: its name is refused. Email addresses at `players.local` are reserved for guest players |
| `/login` | Public | Sign in with email and password |
| `/dashboard` | Signed in | Match and player totals, and the latest matches; redirects to `/login` otherwise |
| `/matches` | Signed in | Match history, newest first, 20 per page with previous and next links; redirects to `/login` otherwise |
| `/matches/new` | Signed in | Record a match: pick or type four players and the sets won by each team |
| `/scoreboard` | Public | Leaderboard and latest matches; player names link to their profile |
| `/players/[id]` | Signed in | One player's record, recent matches and results with each partner; redirects to `/login` otherwise. Legacy players without an account (negative ids) have no profile and appear as partners without a link |
| `/link` | Signed in | Link a Garmin watch: type the pairing code the watch shows (case, spaces and dashes are ignored) and confirm; redirects to `/login` otherwise and returns to `/link` after signing in |

## API

All routes are under `/api` and return JSON. Errors have the shape `{ "error": "message" }`.

Routes marked "auth" need a session: either the `auth_token` cookie set by login or register, or an `Authorization: Bearer <token>` header (used by the Garmin watch app). Without one they return `401`.

Usernames and player names follow one rule: 2 to 40 characters after trimming and collapsing inner whitespace, with at least 2 visible characters. A character is what a reader sees as one character (a grapheme cluster), not a UTF-16 code unit: an emoji such as 😀, a flag, an emoji joined with U+200D (👨‍👩‍👧), and a letter with combining accents (`e` + U+0301) each count as one, so "😀" and "é" are too short while "李明" is accepted, and 40 such characters are allowed. Whatever it counts as, a name is also refused as too long ("must be at most 40 characters") above 400 UTF-16 code units, so invisible characters or combining marks cannot make it arbitrarily long. Invisible characters (Unicode default-ignorable and format characters, such as U+200B zero width space, U+200C/U+200D, U+2060 word joiner and U+FEFF) count towards neither limit; a character that includes them, such as an emoji joined with U+200D, counts once. The prepended concatenation marks (U+0600 to U+0605, U+06DD, U+070F, U+0890, U+0891, U+08E2, U+110BD, U+110CD) are format characters but are drawn, so they count. U+2800 braille pattern blank looks empty and does not count towards the minimum, so "⠀⠀" is refused. A name without 2 visible characters is refused with `400` and the usual "must be at least 2 characters" error. Invisible characters are not removed from names that pass: a name is stored as given (trimmed), and its match key is unchanged.

| Method and path | Auth | Purpose |
|---|---|---|
| `POST /api/auth/register` | No | Create an account from `username`, `email`, `password` (`400` unless the username is 2 to 40 characters after trimming, at least 2 of them visible; the trimmed name, with inner whitespace collapsed, is stored), or claim the guest profile with that username (usernames match regardless of Unicode case and extra whitespace; only guests without an owning account, which are the guests from before #155, are claimed, and only when matches with them were recorded by at most one account: a guest several accounts played with, such as the shared watch "Guest 1" from before #155, gives `409`; an email address at `players.local`, the guest domain, gives `400`; the lowest-id matching one is claimed and renamed to the name as registered; `409` if an account already has it, or if legacy data holds another guest under exactly that name, such as guests `ana` and `Ana` when registering `Ana`: no guest is claimed or merged then); sets the session cookie and also returns the token |
| `POST /api/auth/login` | No | Sign in with `email`, `password`; sets the session cookie and also returns the token. Guest profiles cannot sign in (`403`) |
| `POST /api/auth/logout` | No | Clears the session cookie |
| `POST /api/device/code` | No | Start pairing a watch. Returns `{ device_code, user_code, verification_path: "/link", expires_in: 600, interval: 5 }`. `user_code` is 6 characters from `23456789ABCDEFGHJKLMNPQRSTUVWXYZ` (no 0/O, 1/I); the watch shows it and keeps `device_code` secret. `429` with `Retry-After` after 10 codes per IPv4 address or IPv6 /64 in a 10-minute window, or after 100 codes in total from callers whose IP is unknown (the IP is found with `TRUSTED_PROXY_HOPS`, see [Client IP and proxies](docs/agents/INSTRUCTIONS.md#client-ip-and-proxies)) |
| `POST /api/device/approve` | Auth (web session) | Link the pairing with `{ user_code }` (case, spaces and dashes ignored) to the current user. `404` for an unknown or expired code, `409` for a code already approved, `403` with a device token, `429` with `Retry-After` after 10 attempts per user in a 10-minute window |
| `POST /api/device/token` | No | Polled by the watch with `{ device_code }`, at most every `interval` seconds. `428 { "error": "authorization_pending" }` until approved; then `{ token, username }` exactly once. `410 { "error": "expired_token" }` once expired or already collected, `404` for an unknown code. A poll less than `interval` minus 1 second after the last answered one gets `400 { "error": "slow_down" }` (RFC 8628); the device should then poll 5 seconds less often. The token is a bearer token valid for 180 days, marked as a device token and recorded as a paired device (see [Paired devices](#paired-devices)) |
| `GET /api/devices` | Auth (web session) | The caller's paired watches, newest first: `{ devices: [{ id, created_at, expires_at, last_seen_at }] }` with ISO 8601 times; `last_seen_at` is `null` until the device's first request and is updated at most every 5 minutes. Expired devices are left out. `403` with a device token |
| `DELETE /api/devices/[id]` | Auth (web session) | Revoke one of the caller's devices: its token gets `401` from the next request on. Returns `{ message: "Device revoked", id }`. `404` for an unknown id and for another user's device, `403` with a device token |
| `GET /api/me` | Optional | The current user, or `{ "user": null }` (also for an invalid or expired token). `401` for a device token whose device was revoked or that was issued before device records (see [Paired devices](#paired-devices)) |
| `GET /api/users?q=&limit=` | Auth | Search players by username (default limit 20). Guests that belong to another account are left out |
| `POST /api/users` | Auth | Find a player by `username` (regardless of Unicode case and extra whitespace): a registered account, else one of the caller's own guests; or create a guest profile that belongs to the caller (`201` when created; `400` unless the name is 2 to 40 characters after trimming, at least 2 of them visible; `400` `The guest name "<name>" is not available; choose another name` when an older account already holds that guest's address) |
| `GET /api/matches` | Auth | Matches newest first (`created_at` then `id`, descending), paged by `page` (from 1, default 1) and `pageSize` (default 50, values above 50 are capped). Returns `{ matches, total, page, pageSize }`; a page past the end has an empty `matches`. `page` or `pageSize` that is not a whole number of at least 1 returns 400 |
| `POST /api/matches` | Auth | Record a match from `team1_player1`, `team1_player2`, `team2_player1`, `team2_player2` and `team1_sets`, `team2_sets`. Each player is one of: `{ "userId": id }` (an account, a guest from before #155 or one of the caller's own guests; with `username` as well, an unknown id falls back to the name); `{ "username": name }` (the registered account with that name, else the caller's own guest of that name, created if needed); or a plain string, which is always a guest name: the caller's own guest of that name, created if needed, never a registered account (the watch sends its "Guest 1" to "Guest 3" this way). Guests created here belong to the caller, so other accounts' guests with the same name are different players; names match regardless of Unicode case and extra whitespace, and a caller's "Ann Lee" and "Ann-Lee" are one guest. Returns `201` with `{ message, matchId, players }`. Takes an optional idempotency key, see [Retrying a match submission](#retrying-a-match-submission) |
| `PATCH /api/matches/[id]` | Auth | Replace the players and sets of a match; only its creator (`created_by`) may. Same body as `POST /api/matches`. Returns `{ message, matchId, players }`. `400` for a malformed id or invalid body, `403` for another user, `404` for an unknown id |
| `DELETE /api/matches/[id]` | Auth | Delete a match and its player links; only its creator may. Returns `{ message, matchId }`. `400` for a malformed id, `403` for another user, `404` for an unknown id |
| `GET /api/leaderboard` | Auth | The computed leaderboard |
| `GET /api/players/[id]` | Auth | One player's profile: `player` (`id`, `username`, `is_guest`), `stats` (their leaderboard entry, all zeros without matches), the 10 most `recent_matches`, `partners` with the record and win rate with each, and `most_frequent_partner`. Matches and partners cover the same matches as `stats`, including legacy matches that are counted by name because they could not be linked; a partner there who has no account carries the legacy player's negative synthetic id from the leaderboard. `400` for a malformed id, `404` for an unknown id or a legacy player's negative synthetic id |
| `GET /api/watch/summary` | Auth | Compact standing for the Garmin watch, always under 2 KB: `{ me: { rank, played, wins, draws, losses, points }, top: [{ rank, name, points }] }` with the first 10 leaderboard entries. Players level on points, set difference and sets won share a rank and the next rank skips the shared places (1, 2, 2, 4). `me.rank` is `null` while the caller has no matches. Names are cut to 20 characters (the last one becomes `…`) |
| `GET /api/watch/players` | Auth | Up to 20 players to pick on the watch: `{ players: [{ id, name }] }`. The caller is left out. First the players who shared the most matches with the caller, as partner or opponent; then the rest by matches played; ties by name. Users without matches fill the remaining places. Guests that belong to another account are left out. Names are cut as in the summary |
| `GET /api/watch/live` | Auth | The live matches the caller plays in as partner or opponent (picked by user id on the scoring watch; guest slots never match), for the watch's **Live match** menu entry: `{ matches: [{ id, scorer }] }`, newest update first, at most 3, `scorer` cut like the summary's names. The caller's own matches as scorer and matches not updated for 30 minutes are left out. Empty unless the caller has a linked watch (an unexpired paired device), so a web session of a user without one always gets `[]` |
| `POST /api/watch/live` | Auth (any session; the caller is the scorer) | Start or update the caller's live match (the score on the scoring watch, shown to the other players). Body `{ key, players: { partner, opponent1, opponent2 }, state: { points, games, sets, server, tieBreak, finished } }`: `key` is the match's idempotency key (1 to 64 characters); each player is `{ "userId": id }` (a registered account other than the caller, not a guest) or a guest name string (2 to 40 characters); the four players must be different people. `points` is two display values (strings of 1 to 8 characters such as `"40"` and `"AD"`, or whole numbers, stored as strings), `games` two whole numbers 0 to 99, `sets` two whole numbers 0 to 20, `server` `1` or `2`, `tieBreak` and `finished` booleans; team 1 is the caller and the partner. Unknown fields are dropped. The same `key` from the same caller updates the match. Returns `{ id }`; `400 { error }` for invalid input, `409 { "error": "Match already saved" }` when the caller already saved a match with that key. Live matches not updated for 30 minutes are removed |
| `GET /api/watch/live/[id]` | Auth (the match's partner or an opponent) | The read-only score of one live match: `{ myTeam, names, updatedAt, points, games, sets, server, tieBreak, finished }`. `myTeam` is the caller's team (1 is the scorer and the partner, 2 the opponents); `names` is `[[scorer, partner], [opponent1, opponent2]]`, cut like the summary's names; `updatedAt` is in milliseconds since the epoch; the score fields are as sent by the scorer, with team 1 first. `400` for a malformed id; `404 { "error": "Live match not found" }` alike for an unknown, ended or stale (30 minutes without update) match and for any caller who is not its partner or an opponent, the scorer included |
| `POST /api/watch/live/end` | Auth (the scorer) | End the caller's live match with `{ key }`. Returns `{ ok: true }` whether or not it existed; `400` for a bad key. Saving the match with `POST /api/matches` and the same idempotency key also ends it |

### Paired devices

Every device token handed out by `POST /api/device/token` is recorded as a device of the user who approved the pairing; the device's `id` is the token's `jti` claim. A device token works only while its device exists: after `DELETE /api/devices/[id]`, or once it expires after 180 days, every route that needs a session answers `401`, as does `GET /api/me`. The watch then has to pair again. Other devices and web sessions are not affected, and web session tokens are never looked up.

Device tokens issued before device records existed (#109) have no `jti` and no record, so they are refused with `401` too: those watches have to pair once more.

Listing and revoking devices needs a web session (cookie or a bearer token from login); a device token gets `403`, so a lost watch cannot see or revoke the user's other devices. A device token in the `auth_token` cookie does not sign anyone in to the web pages.

### Retrying a match submission

A client whose connection drops (the watch's Bluetooth link to the phone does often) cannot tell whether `POST /api/matches` went through. To retry safely it sends an idempotency key: the `Idempotency-Key` header, or the `client_id` body field (`400` if both are given and differ). A key is 1 to 64 characters (`400` otherwise) and is compared exactly; generate a new random one, for example a UUID, for each match.

- The first request with a key records the match as usual (`201`).
- A repeat with the same key from the same user records nothing and returns the original match with `200`: `{ message: "Match already recorded", matchId, players }`, whatever the repeat's body says. This also holds for two requests that arrive at the same time.
- Keys belong to the user who sent them: the same key from another user records a separate match. A key is free again once its match is deleted.
- Requests without a key behave exactly as before. The key is never returned in match lists.

Cross-origin browser clients on an allowed origin can use either: the CORS preflight allows the `Idempotency-Key` header along with `Content-Type` and `Authorization`.

`proxy.ts` handles CORS for `/api/*`. Which other origins may call the API is configured through environment variables (see [INSTRUCTIONS.md](docs/agents/INSTRUCTIONS.md)).

## Project layout and contributing

The repository layout, the workflow for picking up issues, and the code, testing and pull request rules are in [docs/agents/](docs/agents/):

- [INSTRUCTIONS.md](docs/agents/INSTRUCTIONS.md): setup, commands, environment variables, layout
- [GUIDELINES.md](docs/agents/GUIDELINES.md): code style, branches, definition of done
- [TESTING.md](docs/agents/TESTING.md): how tests are written and run
