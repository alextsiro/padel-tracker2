# Instructions

How to set up, run and work on Padel Tracker.

## Setup

Requires Node.js **22.22.2 or later** on the 22 line (or 24.15.0+ on 24, or 26+). The `engines` field in `package.json` holds the exact range, `^22.22.2 || ^24.15.0 || >=26.0.0`. It comes from the `jsdom` dev dependency (used by the component tests) and its `w3c-xmlserializer` dependency; other test dependencies need at least 22.12 (`vitest`), 22.14 (`whatwg-url`, `tr46`, `data-urls`) or 22.19 (`undici`). On an older 22.x, `npm ci` warns with `EBADENGINE` and the jsdom component tests can fail. Check with `node --version`.

```bash
npm ci
```

```bash
npm run dev
```

The app runs at http://localhost:3000. With no configuration it stores data in `data/padel.db`; the `data/` folder and the file are created on first request. For any local `file:` URL the app creates the missing parent folders.

Environment variables (put them in `.env.local`, which is not committed; `.env.example` lists them all):

| Variable | Purpose | Default |
|---|---|---|
| `TURSO_DATABASE_URL` | libSQL URL, `file:` path or Turso URL | `file:./data/padel.db` |
| `TURSO_AUTH_TOKEN` | Turso token, only for a remote database | none |
| `JWT_SECRET` | Signs session tokens. Required in production (at least 32 characters, e.g. `openssl rand -base64 48`) | random per-process secret outside production (sessions end on restart) |
| `ALLOWED_ORIGINS` | Comma-separated origins allowed to call `/api/*` cross-origin (for example a web client on another host). Each entry needs a scheme, e.g. `https://example.com`; entries without one are ignored. The app's own origin always works. | none (same-origin only) |
| `TRUSTED_PROXY_HOPS` | How many reverse proxies in front of the app append to `X-Forwarded-For`; used to find the caller's IP for the pairing-code rate limit (see [Client IP and proxies](#client-ip-and-proxies)). A whole number >= 0; `0` trusts no proxy header | `1` |

Production runs on Turso. Creating the database, setting these variables, importing an existing SQLite file, and backup and restore are described in [DEPLOYMENT.md](../DEPLOYMENT.md).

### Client IP and proxies

`POST /api/device/code` is limited to 10 codes per client in 10 minutes. `clientIp()` in `lib/client-ip.ts` finds the client's IP, and `rateLimitKey()` turns it into the key:

- **The proxy must append the client address to `X-Forwarded-For`.** The app trusts only the right-most `TRUSTED_PROXY_HOPS` entries, so the proxy next to the app has to add the address it received the request from to whatever header the client sent, not pass the client's header through unchanged or put the address only in `X-Real-IP`. With a proxy that does not append, the key is either chosen by the client (it sends its own `X-Forwarded-For`) or the proxy's own address (one bucket shared by everyone). For nginx:

  ```nginx
  location / {
      proxy_pass http://127.0.0.1:3000;
      # Appends $remote_addr to the X-Forwarded-For the client sent.
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
      proxy_set_header X-Real-IP $remote_addr;
      proxy_set_header Host $host;
      proxy_set_header X-Forwarded-Proto $scheme;
  }
  ```

  `proxy_set_header X-Forwarded-For $remote_addr;` (replacing the header with the peer address) also works with `TRUSTED_PROXY_HOPS=1`. Caddy's `reverse_proxy` appends by default.

- Every proxy appends the address it received the request from to `X-Forwarded-For`, so only the right-most entries come from proxies you run or trust; anything further left was sent by the client and can be forged. The app takes the entry `TRUSTED_PROXY_HOPS` places from the right (the left-most one when the header has fewer entries). Without `X-Forwarded-For` it uses `X-Real-IP`. Ports, IPv6 zone ids (`%eth0`) and IPv4-mapped IPv6 prefixes (`::ffff:198.51.100.2`, also in hex) are dropped, and IPv6 is written in one canonical form, so every spelling of an address is the same IP; an entry that is not an IP address counts as no IP.
- **Why the default is `1`:** production runs on Vercel (#18), which replaces the header with the client address, and one hop is right for the common setups: a single reverse proxy that appends the peer address (nginx with `$proxy_add_x_forwarded_for`, Caddy, Fly.io, Render, Railway) and platforms that replace the header with the client address alone (Vercel). It is never worse than the old behaviour, which trusted the left-most, client-written entry. Set `2` when two appending proxies sit in front (for example Cloudflare in front of nginx).
- `0` trusts no proxy header, so no client IP is known (see below). Use it only when the app is reached without a proxy and you accept no per-IP limit.
- A bare `next start` reachable directly from the internet is not a supported setup for this limit: Next.js sets `X-Forwarded-For` to the socket address only when the request has none, so a client can send its own header and pick its key. Put a reverse proxy in front.
- **One IPv6 /64 is one client** (#144). An IPv4 address (and an IPv4-mapped IPv6 one) is keyed as a whole. So is an IPv6 address that carries an IPv4 client in its last 32 bits (#151): NAT64 `64:ff9b::/96` (`64:ff9b::192.0.2.33`), IPv4-translated `::ffff:0:0:0/96` (`::ffff:0:192.0.2.33`) and the deprecated IPv4-compatible `::/96` (`::192.0.2.33`) are keyed on the embedded IPv4 address, the same key as that client reaching the app over IPv4, so IPv4 users behind an IPv6-only gateway do not all share one bucket. In `::/96` only addresses outside `0.0.0.0/8` count, so the unspecified address `::` and the loopback `::1` stay IPv6 (key `::/64`). Any other IPv6 address is keyed on its first 64 bits, for example `2001:db8:0:1::/64` for `2001:db8::1:abcd:1234:5678:9`: ISPs and hosts give one customer at least a /64 and the customer can use any address in it, so a per-address limit would let one client request codes without limit. Several users behind one /64 (one household or office) share the 10 codes, which is plenty for pairing watches by hand.
- **No client IP** (no usable header, or `TRUSTED_PROXY_HOPS=0`): the per-IP limit is replaced by one site-wide bucket for all such callers, `SITE_CODE_RATE_LIMIT` in `lib/device-pairing.ts` = 100 codes in 10 minutes, and the server logs one warning per process. It is a constant rather than a variable because only a misconfigured deploy reaches it: 100 is far more than people pair by hand, so it does not get in the way while the proxy is being fixed, yet it bounds the rows these callers add to the `device_pairings` table (pairings are deleted a day after they expire, so callers with no IP leave at most about 14,400 rows; each caller with a known IP is held to its own limit of 10). Callers with a known IP are never counted in it. Before #110 every such caller shared the per-IP limit of 10 in one `unknown` bucket, so ten requests from anyone locked out pairing for everyone for 10 minutes; from #110 to #144 there was no limit at all.

`POST /api/device/token` is paced per pairing instead: a poll that arrives less than `interval` minus one second (4 s; the second absorbs network jitter) after the last answered poll gets `400 { "error": "slow_down" }` (RFC 8628) and changes nothing. A device that gets it should poll 5 seconds less often from then on.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm run start` | Production build and server |
| `npm test` | Unit and integration tests |
| `npm run test:coverage` | Tests with the 70% coverage gate |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript check |
| `npm run db:migrate` | Apply pending schema migrations to the configured database (`TURSO_DATABASE_URL`) and list the applied versions. Like Next.js, it reads `.env.local` and `.env` (the `.env.development*` files too, or the `.env.production*` files instead when `NODE_ENV=production`); variables exported in the shell win. It prints the database URL it migrates, without credentials or query string. The app also applies them on its first database call, so this is only needed to migrate ahead of a deploy |
| `npm run test:garmin` | Builds the Garmin watch app for every target device and runs its unit tests in the Connect IQ simulator, in Docker (`scripts/garmin-test.sh`; see [Building and testing](#building-and-testing)) |
| `npm run test:e2e` | API end-to-end script against a built app (`npm run build` first). Starts `next start` on port 3456 (`E2E_PORT`) with a throwaway database (`E2E_DB_PATH`) and a random `JWT_SECRET` unless one is set; the server log goes to `$RUNNER_TEMP`, `$TMPDIR` or `/tmp` (`E2E_LOG_DIR`) |

## Database migrations

The schema is managed by numbered migrations in `lib/migrations/`. The applied versions are recorded in the `schema_migrations` table. The app applies pending migrations on its first database call (`getDb()` in `lib/db.ts`); `npm run db:migrate` runs the same code. There is no other way to change the schema.

- Migration 1 (`001_initial_schema.ts`) is the schema as it was before versioned migrations. It also upgrades databases created by older code. A database that already has that schema gets version 1 recorded without running it.
- Migration 2 (`002_username_key.ts`) adds `users.username_key`: `legacyNameKey()` of the username (trimmed, inner whitespace collapsed, JavaScript `toLowerCase()`, which folds case for all of Unicode, unlike SQLite `LOWER()`). It fills the key for existing users in JavaScript and adds an index and a trigger that refuses a user inserted without a key. Every code path that inserts a user or changes a username must set `username_key` too. Player lookups, guest creation and the register uniqueness check match on this key and pick the lowest id when several users share it (existing data may hold case variants, so the key is not UNIQUE).
  - Once migration 2 has run, builds from before #81 cannot insert users: they do not set `username_key`, so the trigger rejects the insert and register and guest creation return 500. To roll back to such a build, first drop the trigger: `DROP TRIGGER IF EXISTS users_username_key_required;`. Rows that build inserts get no key, so lookups cannot find them; if you later move forward again, recreate the trigger and fill the missing keys (re-running migration 2's `up` does both, for example after `DELETE FROM schema_migrations WHERE version = 2`).
- Migration 3 (`003_device_pairing.ts`) adds two tables for watch pairing (#93). `device_pairings` holds one row per pairing: the SHA-256 of the device code (the code itself is never stored), the short `user_code` (UNIQUE), `user_id` (null until approved), `status` (`pending`, `approved`, `collected`) and `created_at` / `expires_at` in milliseconds since the epoch. `rate_limits` holds fixed-window counters (`key`, `window_start` in milliseconds, `count`) for `lib/rate-limit.ts`. Both are new tables created with `IF NOT EXISTS`, so `up` can run again, and older builds simply ignore them; rolling back needs no action. Logic is in `lib/device-pairing.ts`. Pairings are deleted a day after they expire, and rate-limit rows once their window has passed.
- Migration 4 (`004_match_client_id.ts`) adds `matches.client_id`, the optional idempotency key of `POST /api/matches` (#95), and the unique index `idx_matches_client_id` on `(created_by, client_id)`, so a key can be used once per user. Matches without a key keep `NULL`, which never collides. `submitMatch()` in `lib/matches.ts` relies on the index: of two concurrent submissions with the same key, the second write fails on it and the first match is returned. `listMatchesPage()` lists its columns instead of `m.*` so the key stays out of `GET /api/matches`. Rolling back to a build from before #95 is safe: it ignores the column and inserts `NULL`.
- Migration 5 (`005_devices.ts`) adds the `devices` table (#109): one row per device token handed out by watch pairing. `id` is a random UUID that is also the token's `jti`, `user_id` the user who approved the pairing, `created_at`, `expires_at` (180 days later, like the token) and `last_seen_at` (null until the first request) in milliseconds since the epoch. `withAuth` and `GET /api/me` accept a device token only while its row exists, belongs to the token's user and has not expired; revoking deletes the row. `last_seen_at` is written at most every 5 minutes per device, so most device requests cost one indexed read; if that write fails it is logged (without the token) and the request continues. Rows are deleted a day after they expire (when a new device is recorded). Logic is in `lib/devices.ts`. Device tokens issued before this migration have no `jti` and no row, so they are refused and those watches must pair again. It is a new table created with `IF NOT EXISTS`, so `up` can run again. Rolling back to a build from before #109 needs no action: it ignores the table, but it also accepts every device token again, revoked ones included, until it is moved forward.
- Migration 6 (`006_pairing_last_poll.ts`) adds the nullable `device_pairings.last_polled_at` (#110): when the device's last answered token poll arrived, in milliseconds since the epoch. `collectDeviceToken()` answers a poll sooner than `PAIRING_MIN_POLL_GAP_MS` after it with `slow_down`; the check and the new time are one conditional `UPDATE`, so of two concurrent polls only one gets through. Existing pairings keep `NULL`, which allows the next poll. The column is added only when missing, so `up` can run again. Rolling back to a build from before #110 needs no action: it ignores the column and does not pace polls.
- Migration 7 (`007_guest_owner.ts`) adds `users.guest_owner_id` (#155): the account that created a guest player, NULL for registered accounts and for every guest from before the migration (those stay shared by name, as before; claiming or merging them is not done). `users.username` was UNIQUE, which allowed only one "Guest 1" in the whole database, so `up` first checks with `PRAGMA table_info(users)` that the table has exactly the seven columns it copies (`id`, `username`, `email`, `password`, `is_guest`, `created_at`, `username_key`) and otherwise throws without changing anything, so no column is dropped silently; then it rebuilds `users` through `client.migrate()` (one transaction with foreign keys off): it copies every row with its id, carries over the AUTOINCREMENT counter, replaces the UNIQUE with the unique index `idx_users_username` over the rows without an owner, adds `idx_users_guest_owner` and recreates the other indexes and the `username_key` trigger. It returns early once the column exists, and the batch's first statement fails if another instance rebuilt the table meanwhile, so it never rebuilds twice. Rules in `lib/players.ts`: a new guest belongs to the user recording the match (or calling `POST /api/users`) and has the email `guest+<ownerId>+<slug>@players.local` (the slug, built by `guestSlug()` in `lib/guest-slug.ts`, uses only Latin characters (owner decision on #182): the name is lower-cased, accents are removed with NFKD ("Émile" and "Emile" are one guest, "Émile" and "Mile" two), Greek and Cyrillic letters are transliterated letter by letter with a small table ("Νίκος" is `nikos`, "Γιώργος" `giorgos`, final ς is s, no digraph rules), and every run of other characters becomes one hyphen; a name that still has a letter or digit the table does not know (Chinese, Arabic, ...) or has no letter or digit at all gets the slug `x<hash>`, or `<latin>-x<hash>` when it also has Latin letters or digits ("Ann 王" is `ann-x0619ec6ca088`), where `<hash>` is the first 12 hex digits of the SHA-256 of the folded name (lower-cased, NFKD without marks, lower-cased again, table letters transliterated, every run of characters other than letters, digits and symbols turned into one hyphen), so such names never share one slug; table entries, the folding and the hash must never change, only entries be added, since a guest's email is permanent; `tests/lib/guest-slug.test.ts` pins exact slugs), so one owner's "Ann Lee", "Ann-Lee", "ann  lee" and "Ann_Lee" are one guest, found by name key or by guest email (the lookup by guest email only matches guest rows, `is_guest = 1`, so a registered account is never returned as a guest), and two of them in one match are refused as the same person; guests created before #182 keep the email of the old rule (the lower-cased name with every run of characters other than a-z and 0-9 turned into one hyphen, `player` when nothing was left, so every Greek name was `player`); they are found by name key, and by that old email only for a name with the same new slug, so a different Greek name never resolves to an old Greek guest, and a name whose new email an old guest of another name holds ("Player", or "Mile" next to an old "Émile") is refused as not available instead of being merged; this is on purpose (owner decision on #62), so do not change the guest email scheme without asking; creating a guest whose address an older account already holds (one registered with a guest-domain email before registration refused them) is refused with 400 `The guest name "<name>" is not available; choose another name` instead of failing on the unique email index (#179), and the legacy backfill leaves such a match unlinked (with a warning) while the leaderboard fallback still counts it; a plain string player slot is always a guest name and only finds the caller's own guests, never a registered account; `{ username }` finds a registered account first, then the caller's own guest; `{ userId }` is refused for another account's guest. Search, `GET /api/watch/players`, registration (claim and name check; it also refuses to claim an unowned guest whose matches were recorded by more than one account, and refuses emails on the guest domain `players.local`) and the legacy name matching of the backfill and the leaderboard fallback ignore other accounts' guests. Rolling back to a build from before #155 needs no action, but that build treats all guests as shared again.
- Migration 8 (`008_live_matches.ts`) adds the `live_matches` table (#188): the score of a match being played right now on a scorer's linked watch, separate from `matches` and deleted when the match ends or is saved. Columns: `id` (AUTOINCREMENT, so an ended match's id is never reused), `scorer_id`, `client_key` (the watch's match key, 1 to 64 characters, later the match's idempotency key), one id column and one name column per other player (`partner_id`/`partner_name`, `opponent1_id`/`opponent1_name`, `opponent2_id`/`opponent2_name`; a CHECK keeps exactly one of each pair set, so a guest is stored only by name and never gets a user row), `state` (JSON text, checked by `json_valid`), and `created_at` / `updated_at` in milliseconds since the epoch. The unique index `idx_live_matches_scorer_key` on `(scorer_id, client_key)` makes start/update one upsert; one index per player id column and `idx_live_matches_updated` make "matches where user X plays" and "rows older than T" cheap. Team 1 is the scorer and the partner. A row not updated for longer than `LIVE_MATCH_STALE_MS` (30 minutes) is stale: it is never listed or read, and `deleteStaleLiveMatches()` removes it. Logic is in `lib/live-matches.ts`. It is a new table created with `IF NOT EXISTS`, so `up` can run again; rolling back needs no action.
- To change the schema, add the next numbered file (for example `002_add_match_location.ts`) exporting a `Migration` with the next `version`, and append it to the list in `lib/migrations/index.ts`. Migrations are imported statically because the Next.js build bundles server code; the folder is never read at runtime.
- Never edit, renumber or remove a migration that has been merged. A version is recorded only after its `up` succeeds, so write `up` so that it can run again after failing part way through.

## Repository layout

| Path | Contents |
|---|---|
| `app/` | Pages (`login`, `register`, `dashboard`, `matches`, `matches/new`, `scoreboard`, `players/[id]`, `link` (approve a watch pairing code)) |
| `app/api/` | Route handlers: `auth/*`, `device/*` (watch pairing), `devices` and `devices/[id]` (list and revoke paired watches), `me`, `users`, `matches`, `matches/[id]` (edit and delete, creator only), `leaderboard`, `players/[id]`, `watch/summary` and `watch/players` (compact responses for the Garmin watch), `watch/live` and `watch/live/end` (the scoring watch's live match; validation in `lib/live-match-routes.ts`; `GET watch/live` lists the live matches the caller plays in), `watch/live/[id]` (the read-only score for the other players, `lib/live-match-read.ts`) |
| `components/` | Shared React components |
| `lib/db.ts` | Database client; runs the migrations and the legacy match backfill on first use |
| `lib/migrations/` | Numbered schema migrations and their runner (see [Database migrations](#database-migrations)) |
| `lib/auth.ts`, `lib/middleware.ts` | JWT signing, sessions, `withAuth` wrapper and `checkToken()` (also checks device tokens against `devices`) |
| `lib/device-pairing.ts`, `lib/devices.ts`, `lib/rate-limit.ts`, `lib/client-ip.ts` | Watch pairing (device code flow), paired devices (record, check, list, revoke), database-backed fixed-window rate limits, caller IP from proxy headers (`TRUSTED_PROXY_HOPS`) |
| `lib/players.ts` | Player lookup, guest creation, search |
| `lib/live-matches.ts` | Live matches scored on a watch (#188): upsert and delete by scorer and key, list and read for a player, stale cleanup |
| `lib/live-match-read.ts` | What the other players' watches read (#190): `GET /api/watch/live` (only for a user with a linked watch) and `GET /api/watch/live/{id}`, with watch-length names; read-only |
| `lib/name-length.ts` | Name normalisation and the 2–40 character name rule (`nameLengthError()`), shared by the server and the browser; keep it free of server-only imports |
| `lib/stats.ts` | Leaderboard computation, player profiles, the watch summary and player list, and legacy match backfill |
| `lib/redirect.ts` | `safeNextPath()` and `loginUrl()`: the `?next=` page a visitor returns to after logging in, limited to same-origin paths |
| `proxy.ts`, `lib/cors.ts` | CORS headers for `/api/*`, limited to `ALLOWED_ORIGINS` and the app's own origin |
| `tests/` | Vitest tests, mirroring the source layout |
| `scripts/` | API end-to-end script (`e2e-api.sh`), local Garmin build and test (`garmin-test.sh`) and other ad-hoc scripts |
| `docs/DEPLOYMENT.md` | Production setup on Turso: database, variables, migrations, importing an SQLite file, deploying on Vercel, backup and restore |
| `docs/RELEASE.md` | Release checklist: quality gate, migrations, production variables, live smoke test, tagging |
| `docs/GARMIN.md` | Watch app user guide (install, link, score, sync, troubleshooting), building the store package and the Connect IQ Store checklist |
| `docs/agents/` | These reference files |
| `garmin/` | Garmin Connect IQ watch app in Monkey C (see [Garmin watch app](#garmin-watch-app)) |

## Garmin watch app

The watch app is a Garmin Connect IQ **watch app** written in Monkey C, kept in `garmin/`. Code rules are in [GUIDELINES.md](GUIDELINES.md#garmin-watch-app) and test rules in [TESTING.md](TESTING.md#garmin-watch-app-tests).

### Layout

| Path | Contents |
|---|---|
| `garmin/manifest.xml` | App id, type (`watch-app`), target devices, minimum API level, permissions (`Communications`) |
| `garmin/monkey.jungle` | Build configuration: points the compiler at the manifest, `source/` and `resources/` |
| `garmin/source/` | Monkey C source, one class per file. Logic classes are kept apart from `WatchUi` views and delegates |
| `garmin/resources/` | Strings (`resources/strings`), launcher icon, layouts, `properties.xml` and `settings.xml` (the `serverUrl` setting) |
| `garmin/tests/` | Run No Evil unit tests (`(:test)` functions) |
| `garmin/ci/build-and-test.sh` | Builds for every device in the manifest and runs the tests in the simulator (used by CI and by `npm run test:garmin`) |
| `garmin/ci/package.sh` | Builds the store package (`.iq`) with a given developer key; used by `.github/workflows/garmin-release.yml`, which runs only when started by hand and takes the owner's key from the `CIQ_DEVELOPER_KEY_B64` secret |

`garmin/README.md` explains how to build and sideload the app on a developer machine, how to set `serverUrl`, and where CI gets the SDK.

### Building and testing

Watch code is built and tested locally with one command:

```bash
npm run test:garmin
```

It runs `scripts/garmin-test.sh`, which needs Docker (the sprint environment has it): it starts `dockerd` when no daemon answers, generates a throwaway developer key in a temporary directory outside the repository (deleted at the end), pulls the Connect IQ image pinned in the script (the same digest as `CIQ_IMAGE` in `.github/workflows/ci.yml`; `tests/scripts/garmin-test.test.ts` fails when they differ) and runs `garmin/ci/build-and-test.sh` in it, exactly like the **Garmin watch app** CI job. The output has a `Build <device>: OK` line for every device in `garmin/manifest.xml` and ends with the test result, `PASSED (passed=..., failed=0, errors=0)`. The command exits non-zero when a build fails or a test fails or errors. Build output goes to `garmin/bin/`, which is git-ignored, so the working tree stays clean. Set `CIQ_TEST_DEVICE` to run the tests on another device than `fenix7`.

A pull request that touches `garmin/` is merged only after `npm run test:garmin` passes locally on its branch; put the `Build` lines and the `PASSED` line in the pull request. The **Garmin watch app** CI job runs the same build and stays as a second check: when it runs, it must be green too.

### Target devices

Default targets, used in `manifest.xml` and built in CI:

- `fenix7`, `fenix7s`, `fenix7x`
- `epix2`
- `fr255`, `fr265`, `fr955`, `fr965`
- `venu2`, `venu3`
- `venu441mm`, `venu445mm` (Venu 4, 41 mm and 45 mm)
- `vivoactive5`

Minimum Connect IQ API level: **4.0.0**.

All ids were confirmed in #96 against the device files of Connect IQ SDK 9.3.0 (devices retrieved 2026-11-19), the SDK the **Garmin watch app** CI job uses: every id exists and the app builds for each. The Venu 4 ids were added then. The CI job reads the list from `garmin/manifest.xml` and fails when an id is missing from the SDK's device files. The repository owner can change the device list and the minimum API level; agents do not change them unless an issue asks for it.

## Labels

Every issue has one `agent:` role label and one or more `area:` labels.

| Kind | Labels |
|---|---|
| Roles | `agent:backend`, `agent:frontend`, `agent:testing`, `agent:infra`, `agent:docs`, `agent:garmin` |
| Areas | `area:auth`, `area:ci`, `area:db`, `area:flutter`, `area:garmin`, `area:matches`, `area:players`, `area:stats`, `area:ui` |

`agent:garmin` and `area:garmin` are for work on the watch app in `garmin/`. Changes to the API that the watch uses stay `agent:backend`.

## Picking up an issue

1. Take an issue from the **Ready** column that carries your `agent:` label and has no open dependency.
2. Assign yourself and move it to **In progress**.
3. Read the whole issue plus [GUIDELINES.md](GUIDELINES.md) and [TESTING.md](TESTING.md).
4. Create the branch, do the work, and stay inside the issue's scope. The "Out of scope" line is binding.

## Reporting progress and blockers

- Comment on the issue when you start, when the pull request is open, and when anything changes the plan.
- If you are blocked, add the `status:blocked` label and comment with what blocks you and what would unblock it.
- If the issue is unclear, add `status:needs-info`, ask one specific question in a comment, and stop work on the unclear part.
- If you find a problem outside your issue, open a new issue with the template; do not fix it in your branch.

## Handing off

Open a pull request with `Closes #<n>`, what changed, how it was tested and anything left open. Move the issue to **In review**. If you stop before finishing, push your branch and comment on the issue with the branch name, what is done and what remains.
