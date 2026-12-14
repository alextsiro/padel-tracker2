# Deployment

How to run Padel Tracker in production on a [Turso](https://turso.tech) database, how to move an existing SQLite file into it, and how to back it up and restore it.

Everything below uses placeholders such as `<your-db-name>` and `<your-token>`. Replace them with your own values and never paste real values into this file, an issue or a pull request.

Production runs on Vercel, deployed from `main` by Vercel's Git integration; see [Deploying on Vercel](#deploying-on-vercel). The checks to run before and after a release are in [RELEASE.md](RELEASE.md).

The Turso commands are written for the current `turso` CLI. Flags change between CLI versions, so if a command is rejected, check `turso --help` or `turso <command> --help` (for example `turso db create --help`) and the Turso documentation at https://docs.turso.tech.

## What the app needs

The app talks to the database through `@libsql/client` (`lib/db.ts`). It reads these variables (`.env.example` lists them all, and [INSTRUCTIONS.md](agents/INSTRUCTIONS.md#setup) describes them):

| Variable | Production value |
|---|---|
| `TURSO_DATABASE_URL` | The Turso URL of your database, `libsql://<your-db-name>-<your-org>.turso.io`. If it is not set, the app falls back to the local file `file:./data/padel.db`, which is not what you want in production |
| `TURSO_AUTH_TOKEN` | A database token created with `turso db tokens create` |
| `JWT_SECRET` | Required when `NODE_ENV=production` (which `next start` sets): at least 32 characters, or register, login and every signed-in request fail with an error. Generate one with `openssl rand -base64 48`. Changing it signs everyone out |
| `ALLOWED_ORIGINS` | Optional. Comma-separated origins (with scheme, for example `https://padel.example.com`) allowed to call `/api/*` cross-origin. The app's own origin always works |
| `TRUSTED_PROXY_HOPS` | Optional, default `1`. How many reverse proxies in front of the app append to `X-Forwarded-For`; the pairing-code rate limit keys on the entry this many places from the right. Keep `1` for one proxy or a host that replaces the header (Vercel), set `2` for two (for example Cloudflare in front of nginx). The proxy must append the client address to `X-Forwarded-For` (see [Reverse proxy](#reverse-proxy)). Do not expose a bare `next start` without a proxy. See [Client IP and proxies](agents/INSTRUCTIONS.md#client-ip-and-proxies) |

The schema is created and upgraded by the numbered migrations in `lib/migrations/`. The app applies pending migrations on its first database call, and `npm run db:migrate` runs the same code ahead of time (see [Database migrations](agents/INSTRUCTIONS.md#database-migrations)).

### Reverse proxy

`POST /api/device/code` (watch pairing) is rate-limited per client: 10 codes per IPv4 address or per IPv6 /64 in 10 minutes. The app finds the client address in `X-Forwarded-For`, trusting only the right-most `TRUSTED_PROXY_HOPS` entries, so **the proxy in front of the app must append the client address to `X-Forwarded-For`**. A proxy that only sets `X-Real-IP` and passes the client's `X-Forwarded-For` through lets each client pick its own key, or puts everyone in one bucket. Hosted platforms (Vercel, Fly.io, Render, Railway) already do this. For nginx:

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

`$proxy_add_x_forwarded_for` is the client's header with `$remote_addr` appended. If the server logs `Device pairing: no client IP in the proxy headers`, the app cannot see the client address: check the proxy and `TRUSTED_PROXY_HOPS`. Until then all such callers share a site-wide limit of 100 codes in 10 minutes. Details are in [Client IP and proxies](agents/INSTRUCTIONS.md#client-ip-and-proxies).

## Never commit secrets or databases

- Tokens, `JWT_SECRET` and any other secret go in the hosting platform's environment settings or in a local `.env.local` / `.env.production.local`. All `.env*` files except `.env.example` are ignored by git; keep it that way.
- Database files (`data/*.db`, `*.db-wal`, `*.db-shm`) and SQL dumps hold real accounts (usernames, email addresses and password hashes). Never commit them, attach them to issues or pull requests, or copy them into this repository. Keep backups outside the repository folder.
- If a token or secret is ever committed or shared, revoke it (see [Rotating tokens](#rotating-tokens)) and rotate `JWT_SECRET`; deleting the commit is not enough.

## 1. Set up the Turso CLI

Install the CLI (see https://docs.turso.tech/cli/installation for other platforms):

```bash
# macOS
brew install tursodatabase/tap/turso
# Linux, or Windows under WSL
curl -sSfL https://get.tur.so/install.sh | bash
```

Create an account or sign in. Both open a browser:

```bash
turso auth signup   # new account
turso auth login    # existing account
```

## 2. Create the database

Skip this step if you are importing an existing SQLite file: [section 5](#5-import-an-existing-sqlite-file) creates the database from the file instead.

```bash
turso db create <your-db-name>
```

The database is created in your default group and location. To pick them, see `turso db create --help` (`--group`, and `--location` on CLI versions that still support it) and `turso db locations`.

The new database is empty. The app creates the tables itself (step 4).

## 3. Get the URL and a token

```bash
turso db show <your-db-name> --url
turso db tokens create <your-db-name>
```

The first command prints the `libsql://...` URL for `TURSO_DATABASE_URL`. The second prints a token for `TURSO_AUTH_TOKEN`; it is shown once, so copy it straight into your hosting platform's secret settings. By default the token does not expire; `turso db tokens create --help` lists options such as an expiry (`--expiration`) and read-only tokens. The app writes to the database, so it needs a full-access token.

Set the variables wherever the app runs:

```bash
TURSO_DATABASE_URL=libsql://<your-db-name>-<your-org>.turso.io
TURSO_AUTH_TOKEN=<your-token>
JWT_SECRET=<output of: openssl rand -base64 48>
# Optional:
ALLOWED_ORIGINS=https://<your-domain>
TRUSTED_PROXY_HOPS=1
```

On a hosting platform, add them as environment variables or secrets. On a server you run yourself, put them in `.env.production.local` next to `package.json` (ignored by git) or export them in the shell or service definition.

## 4. Run the migrations

From a checkout of the repository, with the production values set in the shell (shell variables win over `.env*` files):

```bash
npm ci
TURSO_DATABASE_URL=libsql://<your-db-name>-<your-org>.turso.io \
TURSO_AUTH_TOKEN=<your-token> \
npm run db:migrate
```

To avoid putting the token in your shell history, put both variables in `.env.production.local` instead and run `NODE_ENV=production npm run db:migrate`: the script loads `.env.local` and `.env` files the way Next.js does (`.env.production*` when `NODE_ENV=production`, `.env.development*` otherwise).

The script prints the database it migrates, without credentials or query string, for example:

```
Migrating libsql://<your-db-name>-<your-org>.turso.io (with TURSO_AUTH_TOKEN)
1  initial schema  (applied 2026-01-01 12:00:00)
```

Check that the URL is the Turso one. If it prints `file:./data/padel.db`, `TURSO_DATABASE_URL` was not picked up and you migrated the local file instead.

Running `npm run db:migrate` is optional: the app applies pending migrations on its first database call anyway. Running it before a deploy shows errors before users do. It is safe to run again; already applied versions are skipped.

### Rolling back to an older build

Migrations only move forward, so check that an older build still works with the upgraded schema before you redeploy it. In particular, once migration 2 (`username_key`) has run, builds from before #81 cannot insert users: a trigger rejects any user row without `username_key`, so registration and guest creation return 500. Drop the trigger before rolling back to such a build:

```bash
turso db shell <your-db-name> 'DROP TRIGGER IF EXISTS users_username_key_required;'
```

Users that the older build creates have no `username_key`, so the current build cannot find them by name. When you move forward again, recreate the trigger and fill the missing keys by running migration 2 again: `turso db shell <your-db-name> 'DELETE FROM schema_migrations WHERE version = 2;'`, then `npm run db:migrate` (it only fills rows whose key is missing).

Once migration 7 (`guest_owner_id`, #155) has run, a build from before #155 still works without any action, but it treats every guest as shared again: a name finds any account's guest of that name, and registering with a guest's name claims it, whichever account created it. Guests it creates have no owner, like the guests from before #155.

## 5. Import an existing SQLite file

Use this to bring the data of an older installation (for example the `data/padel.db` file of the previous repository) into Turso. That file holds real accounts, so it stays outside this repository at all times.

1. **Stop the old app** so nothing writes to the file while you copy it.

2. **Work on a copy, outside the repository**, and keep the original untouched as a backup:

   ```bash
   mkdir -p ~/padel-migration
   cp /path/to/old/data/padel.db ~/padel-migration/padel-import.db
   ```

   If a `padel.db-wal` file sits next to the original, recent writes may still be in it rather than in `padel.db`. Before copying, fold them into the database file with `sqlite3 /path/to/old/data/padel.db 'PRAGMA wal_checkpoint(TRUNCATE);'`, or copy the `-wal` file together with the database (`padel.db-wal` to `padel-import.db-wal`), so the copy holds all the data.

3. **Check the file and switch it to WAL mode.** Turso imports only SQLite files in WAL journal mode (needs the `sqlite3` command-line tool):

   ```bash
   sqlite3 ~/padel-migration/padel-import.db 'PRAGMA integrity_check;'
   sqlite3 ~/padel-migration/padel-import.db 'PRAGMA journal_mode=WAL;'
   ```

   The first command must print `ok`; the second prints `wal`.

4. **Optional rehearsal:** run the migrations against a second local copy to see what the upgrade does before touching Turso:

   ```bash
   cp ~/padel-migration/padel-import.db ~/padel-migration/rehearsal.db
   TURSO_DATABASE_URL=file:$HOME/padel-migration/rehearsal.db npm run db:migrate
   ```

   Read the output for warnings (see [What the upgrade changes](#what-the-upgrade-changes)), then delete `rehearsal.db` (and its `-wal`/`-shm` files).

5. **Create the Turso database from the file:**

   ```bash
   turso db create <your-db-name> --from-file ~/padel-migration/padel-import.db
   ```

   The upload has a size limit (a few GB at the time of writing; check `turso db create --help` and your plan's limits). A Padel Tracker database is far smaller. If `--from-file` is not available in your CLI version, create an SQL dump with `sqlite3 ~/padel-migration/padel-import.db .dump > ~/padel-migration/padel-import.sql` and use `turso db create <your-db-name> --from-dump ~/padel-migration/padel-import.sql` instead (check `turso db create --help` for the exact flag).

6. **Get the URL and a token, and set the variables** as in [step 3](#3-get-the-url-and-a-token).

7. **Upgrade the schema:** run `npm run db:migrate` against the Turso database as in [step 4](#4-run-the-migrations). The old file may have been created before versioned migrations; migration 1 upgrades such a schema and records itself in `schema_migrations`. A file that already has the current schema just gets version 1 recorded.

8. **Smoke test** as in [step 6](#6-smoke-test), and log in with an existing account to confirm the old accounts came across.

9. Delete the working copies in `~/padel-migration` once the import is confirmed, or move them to your backup location. Do not leave them in the repository folder.

### What the upgrade changes

The legacy upgrade in `lib/migrations/001_initial_schema.ts` and the backfill in `lib/stats.ts` change old data in these ways:

- **A very old `matches` table without the `team1_player1` column is dropped**, together with any `match_players` rows, because those matches cannot be converted. Accounts are kept. If the old file has such a table and you want to keep its data, export it before importing (for example `sqlite3 <file> '.dump matches' > matches-legacy.sql`) and keep that file outside the repository.
- A `users` table without `is_guest` gets the column (existing users become regular accounts).
- A `match_players` table without `position` is rebuilt. Rows that do not fit the new unique constraints (the same user twice in one match, or more than two players in a team) are dropped, keeping the lowest id, and the script logs `match_players upgrade dropped N row(s)`.
- Migration 7 rebuilds the `users` table to add `users.guest_owner_id` (the account that created a guest) and to replace the `UNIQUE` constraint on `username` with a unique index over the users without an owner. Every row is copied unchanged with its id; existing guests get no owner and stay shared as before. If `users` has any other columns than `id`, `username`, `email`, `password`, `is_guest`, `created_at` and `username_key` (for example an extra column in an imported file), the migration stops with an error and changes nothing; check with `turso db shell <your-db-name> "PRAGMA table_info(users)"` before deploying.
- Migration 2 adds `users.username_key` (the username trimmed, inner whitespace collapsed and lowercased for all of Unicode) and fills it for every user. Users whose names differ only by case or spacing are all kept; lookups pick the lowest id. From then on a trigger rejects users inserted without a key, which affects rollbacks (see [Rolling back to an older build](#rolling-back-to-an-older-build)).
- **Legacy match backfill:** matches that have only free-text player names and no `match_players` rows are linked to users on the first database call, which is also the first `npm run db:migrate` run. Each name (with surrounding spaces trimmed) is matched to an existing user by username, ignoring case; a name with no user gets a new guest profile. A later registration with that username claims the guest profile and its matches. If the backfill fails, the app logs `match_players backfill failed` and keeps running, and it tries again on the next start.

## 6. Smoke test

Deploy the app with the variables from step 3 (`npm run build`, then `npm run start`, or your platform's equivalent), then:

1. Open `/register` and create a test account (use a throwaway email address, not a real person's).
2. Log out and log in again at `/login` with that account.
3. Record a match at `/matches/new` and check it appears in `/matches`.
4. Open `/scoreboard` and check the leaderboard includes the match.
5. Check the server log has no `JWT_SECRET` or database errors.

The same checks against the API, with `https://<your-domain>` as the app's address:

```bash
BASE=https://<your-domain>
curl -s -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' \
  -d '{"username":"smoketest1","email":"smoketest1@example.com","password":"<a-test-password>"}'
TOKEN=$(curl -s -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d '{"email":"smoketest1@example.com","password":"<a-test-password>"}' | sed -E 's/.*"token":"([^"]+)".*/\1/')
curl -s -X POST "$BASE/api/matches" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"team1_player1":"smoketest1","team1_player2":"smoketest2","team2_player1":"smoketest3","team2_player2":"smoketest4","team1_sets":2,"team2_sets":1}'
curl -s "$BASE/api/leaderboard" -H "Authorization: Bearer $TOKEN"
```

The test account and guest profiles stay in the database; there is no delete endpoint. Remove them afterwards with `turso db shell <your-db-name>` if you do not want them (delete their `match_players` and `matches` rows before the `users` rows).

## Deploying on Vercel

Production is the Vercel project behind https://padel-tracker-rang-rho.vercel.app. There is no deploy workflow in `.github/workflows/`: GitHub Actions is switched off for this repository, so deploys use Vercel's own Git integration instead, and no `VERCEL_*` secrets are needed on GitHub.

Vercel's dashboard changes over time. If a menu below has moved, search the project settings for the term in bold or check https://vercel.com/docs.

### How a deploy happens

- The project is connected to the GitHub repository `alextsiro/padel-tracker2` (project **Settings → Git**).
- The **production branch** is `main` (shown under **Settings → Git** or **Settings → Environments → Production**, depending on the dashboard version). Every push to `main`, which includes every merged pull request, builds and deploys to production with no manual step.
- A push to any other branch, and every pull request, gets a **preview deployment** on its own URL. Previews use the variables of the Preview environment, not Production ones (see below).
- To redeploy without a new commit, open the project's **Deployments** tab, pick the deployment and choose **Redeploy**.
- To roll back, promote an earlier production deployment from the **Deployments** tab (**Promote to Production** or **Instant Rollback**). Check [Rolling back to an older build](#rolling-back-to-an-older-build) first: the database schema does not roll back with it.

### Build settings

Under **Settings → Build and Deployment** (older dashboards: **Settings → General**):

- **Framework Preset:** Next.js.
- **Build Command, Output Directory, Install Command:** leave the defaults (overrides off). Vercel runs `next build` from `package.json` and installs from `package-lock.json`.
- **Root Directory:** empty (the repository root).
- **Node.js Version:** a major version allowed by the `engines` field in `package.json` (22, 24 or later). Vercel also reads `engines`.

The repository needs no `vercel.json`.

### Environment variables

Set them in the project under **Settings → Environment Variables**. The direct link has the form `https://vercel.com/<team>/<project>/settings/environment-variables`, where `<team>` and `<project>` are the slugs in the project's dashboard URL. Each variable is assigned to one or more environments (Production, Preview, Development); the live site uses the **Production** values.

| Variable | Production |
|---|---|
| `TURSO_DATABASE_URL` | Required. The `libsql://` URL from [step 3](#3-get-the-url-and-a-token) |
| `TURSO_AUTH_TOKEN` | Required. A full-access database token (mark it **Sensitive**) |
| `JWT_SECRET` | Required. At least 32 characters, from `openssl rand -base64 48` (mark it **Sensitive**) |
| `ALLOWED_ORIGINS` | Only if a client on another origin calls the API; the site's own origin always works |
| `TRUSTED_PROXY_HOPS` | Leave unset: the default `1` is right for Vercel, which replaces `X-Forwarded-For` with the client address |

What each variable does is in [What the app needs](#what-the-app-needs). Put only names in issues and pull requests, never values.

- **A changed variable needs a redeploy.** A deployment keeps the values it was built with, so after adding or changing a variable, redeploy the latest production deployment (see above) or push a commit. Changing `JWT_SECRET` signs everyone out.
- **Preview deployments** do not see Production-only variables. Without `TURSO_DATABASE_URL` a preview falls back to the local file `file:./data/padel.db`, which does not persist on Vercel. If previews need a database, give the Preview environment its own Turso database and token, never the production ones.

### The `JWT_SECRET` length check

The app refuses a `JWT_SECRET` shorter than 32 characters in production (`lib/auth.ts`). A deploy with a short or missing secret builds and the pages that need no session render, but register, login and every signed-in request fail, and the runtime logs show `JWT_SECRET must be at least 32 characters in production.` (or `JWT_SECRET must be set in production.`). This happened on the live site on 2026-12-14. Fix: generate a new secret with `openssl rand -base64 48`, replace the Production value of `JWT_SECRET`, and redeploy.

### Deployment Protection

Vercel can put **Vercel Authentication** in front of deployments (**Settings → Deployment Protection**). With the usual setting, preview URLs ask for a Vercel login and production stays public. A protected URL answers API calls with a login page or `401` instead of the app's JSON, so the smoke test with `curl`, the Garmin watch and any client on another origin must use the public production URL, or a preview with protection bypassed. If production itself shows a Vercel login page, check this setting.

### Runtime logs

Server errors, including the `JWT_SECRET` and database errors the smoke test checks for, are in the project's **Logs** tab (runtime logs; filter by environment Production). Build errors are in the build log of the deployment in the **Deployments** tab.

### Migrations on Vercel

The app applies pending migrations on its first database call after a deploy. To see errors before users do, run `npm run db:migrate` against the production database from a checkout before merging a change that adds a migration ([step 4](#4-run-the-migrations)).

## Backup and restore

### Back up

Dump the whole database to an SQL file, outside the repository:

```bash
mkdir -p ~/padel-backups && chmod 700 ~/padel-backups
turso db shell <your-db-name> .dump > ~/padel-backups/padel-$(date +%Y%m%d).sql
```

Check the file ends with `COMMIT;` and contains the `users` and `matches` tables. The dump holds real accounts and password hashes: store it somewhere private (encrypted storage, not a shared folder or the repository) and delete old dumps you no longer need.

Turso also keeps its own point-in-time history for a plan-dependent period. See `turso db create --help` (`--from-db` with `--timestamp`) and the Turso documentation for restoring from it.

### Restore

Restore into a new database rather than over the live one, so a failed restore does not lose data:

```bash
turso db create <your-db-name>-restore --from-dump ~/padel-backups/padel-<date>.sql
```

If your CLI has no `--from-dump`, create the empty database and feed the dump to its shell:

```bash
turso db create <your-db-name>-restore
turso db shell <your-db-name>-restore < ~/padel-backups/padel-<date>.sql
```

You can also rebuild a local SQLite file from the dump (`sqlite3 restored.db < padel-<date>.sql`), switch it to WAL mode and import it with `--from-file` as in [section 5](#5-import-an-existing-sqlite-file).

Then:

1. Create a token for the restored database and point `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` at it (step 3).
2. Run `npm run db:migrate` against it (step 4). A dump from an older version of the app is upgraded like an imported file.
3. Redeploy or restart the app and run the smoke test (step 6).
4. Once you are sure, destroy the old database with `turso db destroy <old-db-name>`. This cannot be undone.

## Rotating tokens

```bash
turso db tokens invalidate <your-db-name>    # 1. revokes ALL existing tokens of the database
turso db tokens create <your-db-name>        # 2. new token, valid because it is created afterwards
```

Run them in this order: `invalidate` revokes every token that exists when it runs, including one you created just before it. Then put the new token in `TURSO_AUTH_TOKEN` on the hosting platform and redeploy or restart the app straight away. Expect a short outage: from the `invalidate` until the app runs with the new token, its database calls fail. Check `turso db tokens --help` for the exact subcommands in your CLI version.
