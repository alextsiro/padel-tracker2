# Guidelines

Rules for anyone, human or agent, changing this repository.

## Stack

Next.js 16 (App Router), React 19, TypeScript (strict), Tailwind CSS 4, libSQL (`@libsql/client`, local SQLite file or Turso), `jose` for JWT, `bcryptjs` for password hashes, Vitest for tests.

Next.js 16 has breaking changes compared with older versions. Read the relevant guide in `node_modules/next/dist/docs/` before writing Next.js code (see `AGENTS.md`).

The Garmin watch app in `garmin/` is a separate Garmin Connect IQ project written in Monkey C. Its rules are in [Garmin watch app](#garmin-watch-app); everything else in this file still applies to it unless that section says otherwise.

## Code style

- TypeScript only; no `any` unless a comment says why.
- Keep database access and business rules in `lib/`. Route handlers in `app/api/` parse input, call `lib/`, and shape the response.
- Always use parameterised SQL (`db.execute({ sql, args })`). Never build SQL from user input.
- API errors are JSON: `{ "error": "message" }` with a fitting status code.
- Follow the existing formatting: 2 spaces, single quotes, semicolons.
- `npm run lint` and `npm run typecheck` must pass for the files you touch.

## Garmin watch app

The watch app is a Garmin Connect IQ **watch app** written in Monkey C. It calls this project's HTTPS JSON API with a bearer token (`Authorization: Bearer <token>`, accepted by `withAuth` in `lib/middleware.ts`). Layout, target devices and build details are in [INSTRUCTIONS.md](INSTRUCTIONS.md#garmin-watch-app); tests are in [TESTING.md](TESTING.md#garmin-watch-app-tests).

- All watch code lives in `garmin/` at the repository root. Nothing outside `garmin/` is Monkey C, and nothing in `garmin/` is part of the Next.js app, ESLint or the TypeScript check.
- One class per file; the file is named after the class (for example `MatchScore.mc` holds `class MatchScore`).
- Use Monkey C type annotations (`as Number`, `as String or Null`, typed return values) wherever the SDK allows them.
- Every text the user can see goes in `resources/strings` and is loaded with `WatchUi.loadResource(Rez.Strings.<id>)`. No user-facing literals in `source/`.
- Never hardcode a server URL. The app reads it from its settings (`serverUrl`, editable in Garmin Connect).
- Keep logic (scoring, parsing API responses, building requests, state) in plain classes that do not import `WatchUi`, so they can be unit-tested. `WatchUi` views and delegates only draw and forward input to those classes.
- Watches have little memory and a slow phone link: keep requests and the API responses meant for the watch small.
- Never commit a developer key (`*.der`, `*.pem` or any other signing key) or build output (`garmin/bin/`, `*.prg`, `*.iq`).
- Build and test Monkey C locally with `npm run test:garmin` (`scripts/garmin-test.sh`, which runs the Connect IQ SDK in Docker; see [TESTING.md](TESTING.md#garmin-watch-app-tests)). A pull request that touches `garmin/` is merged only after that command passes locally; the **Garmin watch app** CI check, when it runs, is a second check.

## Branches, commits and pull requests

- Branch from `main`: `<type>/<issue-number>-<short-slug>`, for example `feature/13-match-history`.
- One issue per branch and per pull request.
- Commit messages: imperative subject under 72 characters, body explaining why.
- Pull request title matches the issue title. The description starts with `Closes #<n>` and lists what changed and how it was tested.
- Do not merge your own pull request unless the repository owner asked you to.

## Definition of done

- Every requirement and acceptance criterion in the issue is met.
- Tests are added or updated, and `npm run test:coverage` passes with coverage at or above 70%.
- Lint and typecheck pass.
- Docs are updated when behaviour, commands or environment variables change.
- The pull request is open and CI is green. For a pull request that touches `garmin/`, `npm run test:garmin` has passed locally, and the **Garmin watch app** check is green when it runs.

## Do not change without asking

- The database schema or migrations in `lib/db.ts` and `lib/migrations/`, unless the issue is about them.
- Authentication and session handling (`lib/auth.ts`, `lib/middleware.ts`, `proxy.ts`), unless the issue is about them.
- The coverage threshold in `vitest.config.mts`. It never goes below 70.
- CI workflows in `.github/workflows/`, unless the issue is about them.
- Dependencies: do not add, remove or upgrade packages beyond what the issue needs.
- Never commit secrets, `.env*` files or database files (`data/*.db`).
- Never commit Garmin developer keys or Connect IQ build output (`garmin/bin/`, `*.prg`, `*.iq`).
- The Garmin target device list and minimum API level in [INSTRUCTIONS.md](INSTRUCTIONS.md#target-devices). Only the repository owner changes them, or an issue that explicitly asks for it (such as #96 confirming the ids).
