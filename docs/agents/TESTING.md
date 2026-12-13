# Testing

## Runner and commands

Tests run on [Vitest](https://vitest.dev) with the v8 coverage provider. Configuration is in `vitest.config.mts`.

```bash
npm test
```

```bash
npm run test:coverage
```

Run one file with `npx vitest run tests/lib/stats.test.ts`.

## Where tests live

Tests live in `tests/`, mirroring the source tree, and are named `*.test.ts`:

| Source | Tests |
|---|---|
| `lib/*.ts` | `tests/lib/*.test.ts` |
| `app/api/<route>/route.ts` | `tests/api/<route>.test.ts` |

`tests/helpers.ts` has `freshDb()`, which points the app at a new throwaway SQLite file and returns an initialised client. Call it in `beforeAll`; each test file gets its own database because Vitest isolates files. Never test against `data/padel.db` or a remote database.

Tests can import with the `@/` alias (project root), the same as the app, so route handlers load without mocking their imports.

Code that reads cookies through `next/headers` needs a `vi.mock('next/headers', ...)`; see `tests/lib/auth.test.ts`.

## What must be tested for each change

- New or changed logic in `lib/`: unit tests for the normal path, each validation error and each branch that changes the result.
- New or changed route handler: tests that call the exported handler with a `NextRequest` and check status and body for success, invalid input and unauthenticated access.
- Bug fix: a test that fails without the fix.
- Schema change: a new migration in `lib/migrations/` with a test that it works on a database with the previous schema. `schemaSnapshot()` in `tests/helpers.ts` compares schemas; `tests/lib/db.test.ts` checks that every legacy database ends at the same schema as a fresh one.
- UI-only changes do not need unit tests today, but must not lower coverage.

## Coverage

- Threshold: **70%** for lines, statements, functions and branches, set in `vitest.config.mts`. It is never lowered.
- `npm run test:coverage` prints the report, writes `coverage/lcov.info`, and exits non-zero below the threshold.
- Coverage is measured over the paths in `coverage.include`. It covers `lib/` and `app/api/` now. When an area gets its first tests (for example `components/`), add it to `coverage.include` in the same pull request so the gate applies to it from then on. Do not remove paths from the list.

## CI

`.github/workflows/ci.yml` runs `npm run test:coverage` on every pull request and on pushes to `main`. A pull request below 70% coverage, or with a failing test, fails the **Tests and coverage** check.

The **API end-to-end** job runs `npm run build` and then `npm run test:e2e` (`scripts/e2e-api.sh`), which starts the production server and calls the API with curl. It generates a `JWT_SECRET` per run and keeps the database and server log in the runner temp directory; the log is uploaded as the `e2e-server-log` artifact. A failing request prints `FAIL [step]` with the expected and actual HTTP status and the response body, followed by the server log. When you add or change an API route, add a step to the script.

Never skip, disable or delete a test to make CI pass.
