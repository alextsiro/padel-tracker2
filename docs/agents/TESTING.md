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
| `components/*.tsx` | `tests/components/*.test.ts` |
| `app/globals.css`, `app/layout.tsx`, `app/not-found.tsx` | `tests/app/*.test.ts` (static checks on the source, e.g. `globals-css.test.ts`, or a render with `renderToStaticMarkup`, e.g. `not-found.test.ts`) |

`tests/helpers.ts` has `freshDb()`, which points the app at a new throwaway SQLite file and returns an initialised client. Call it in `beforeAll`; each test file gets its own database because Vitest isolates files. Never test against `data/padel.db` or a remote database.

`insertMatch()` in `tests/helpers.ts` takes an optional `createdAt` (`YYYY-MM-DD HH:MM:SS`). Without it, `matches.created_at` is `CURRENT_TIMESTAMP`, which has whole-second resolution, so matches inserted in one test share a second on most runs but not all. Pass a fixed `createdAt` whenever the result or the code path depends on `created_at` order (newest-first lists, tie-breaks by id); otherwise the test, or the branch coverage it gives, changes with the clock (#154).

Tests can import with the `@/` alias (project root), the same as the app, so route handlers load without mocking their imports.

Code that reads cookies through `next/headers` needs a `vi.mock('next/headers', ...)`; see `tests/lib/auth.test.ts`.

Component tests are `.test.ts` files (Vitest only picks up `*.test.ts`), so they build elements with `createElement` instead of JSX:

- Output that depends only on props: render with `renderToStaticMarkup` from `react-dom/server` and check the HTML; see `tests/components/DashboardGreeting.test.ts`.
- Clicks, typing, effects and `fetch`: start the file with `// @vitest-environment jsdom` and use the helpers in `tests/components/dom.ts` (`mount`, `click`, `type`, `press`, `submit`), which render with `react-dom/client` inside React's `act`. Stub `fetch` with `vi.stubGlobal` and mock `next/navigation` (`useRouter`, `usePathname`, `useSearchParams`); see `tests/components/Navbar.test.ts`.

## What must be tested for each change

- New or changed logic in `lib/`: unit tests for the normal path, each validation error and each branch that changes the result.
- New or changed route handler: tests that call the exported handler with a `NextRequest` and check status and body for success, invalid input and unauthenticated access.
- Bug fix: a test that fails without the fix.
- Schema change: a new migration in `lib/migrations/` with a test that it works on a database with the previous schema. `schemaSnapshot()` in `tests/helpers.ts` compares schemas; `tests/lib/db.test.ts` checks that every legacy database ends at the same schema as a fresh one.
- UI-only changes do not need unit tests today, but must not lower coverage.

## Coverage

- Threshold: **70%** for lines, statements, functions and branches, set in `vitest.config.mts`. It is never lowered.
- `npm run test:coverage` prints the report, writes `coverage/lcov.info`, and exits non-zero below the threshold.
- Coverage is measured over the paths in `coverage.include`. It covers `lib/`, `app/api/` and `components/` now. When an area gets its first tests (for example the pages in `app/`), add it to `coverage.include` in the same pull request so the gate applies to it from then on. Do not remove paths from the list.

## Garmin watch app tests

The watch app in `garmin/` is Monkey C and is tested separately from the TypeScript code.

- Unit tests use the Connect IQ SDK's Run No Evil framework: functions annotated `(:test)` that take a `Logger` and return `true` on success, using `Test.assert`, `Test.assertEqual` and friends. They live in `garmin/tests/`.
- Every non-view class (anything that does not draw or handle input through `WatchUi`) needs tests for the normal path, each error case and each branch that changes the result. Views and delegates are kept thin so they need none.
- A bug fix in Monkey C needs a test that fails without the fix.
- Run them locally with `npm run test:garmin` (`scripts/garmin-test.sh`; needs Docker, which it starts when no daemon answers). It builds the app for every device in `garmin/manifest.xml` in the pinned Connect IQ image and runs the tests in the simulator on `fenix7` (`CIQ_TEST_DEVICE` picks another), the same way as the **Garmin watch app** CI job. It prints `Build <device>: OK` per device, ends with `PASSED (passed=..., failed=0, errors=0)`, and exits non-zero when a build or a test fails. Details are in [INSTRUCTIONS.md](INSTRUCTIONS.md#building-and-testing).
- A pull request that touches `garmin/` is merged only after `npm run test:garmin` passes locally. The **Garmin watch app** CI job stays as a second check and must be green when it runs.
- Monkey C is outside the Vitest coverage figure. It does not count towards, or excuse, the 70% gate: `npm run test:coverage` must still pass at or above 70% for the TypeScript code in every pull request, including Garmin ones.

## CI

`.github/workflows/ci.yml` runs `npm run test:coverage` on every pull request and on pushes to `main`. A pull request below 70% coverage, or with a failing test, fails the **Tests and coverage** check.

The **API end-to-end** job runs `npm run build` and then `npm run test:e2e` (`scripts/e2e-api.sh`), which starts the production server and calls the API with curl. It generates a `JWT_SECRET` per run and keeps the database and server log in the runner temp directory; the log is uploaded as the `e2e-server-log` artifact. A failing request prints `FAIL [step]` with the expected and actual HTTP status and the response body, followed by the server log. When you add or change an API route, add a step to the script.

The **Garmin watch app** job runs when `garmin/**` or the workflow changes (otherwise it reports success without building). It runs in the public `ghcr.io/matco/connectiq-tester` image (Connect IQ SDK, device files and simulator, pinned by digest; see `garmin/README.md`), generates a throwaway developer key, compiles the app with `monkeyc` for every target device in `garmin/manifest.xml` (which matches [INSTRUCTIONS.md](INSTRUCTIONS.md#target-devices)) and runs the Run No Evil tests in the simulator on `fenix7`. The log shows a `Build <device>: OK` line per device and the test results. `npm run test:garmin` runs the same build and tests locally with the same image (`tests/scripts/garmin-test.test.ts` checks that the digest in `scripts/garmin-test.sh` equals the one in the workflow).

Never skip, disable or delete a test to make CI pass. This applies to `(:test)` functions too.
