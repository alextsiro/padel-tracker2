# Guidelines

Rules for anyone, human or agent, changing this repository.

## Stack

Next.js 16 (App Router), React 19, TypeScript (strict), Tailwind CSS 4, libSQL (`@libsql/client`, local SQLite file or Turso), `jose` for JWT, `bcryptjs` for password hashes, Vitest for tests.

Next.js 16 has breaking changes compared with older versions. Read the relevant guide in `node_modules/next/dist/docs/` before writing Next.js code (see `AGENTS.md`).

## Code style

- TypeScript only; no `any` unless a comment says why.
- Keep database access and business rules in `lib/`. Route handlers in `app/api/` parse input, call `lib/`, and shape the response.
- Always use parameterised SQL (`db.execute({ sql, args })`). Never build SQL from user input.
- API errors are JSON: `{ "error": "message" }` with a fitting status code.
- Follow the existing formatting: 2 spaces, single quotes, semicolons.
- `npm run lint` and `npm run typecheck` must pass for the files you touch.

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
- The pull request is open and CI is green.

## Do not change without asking

- The database schema or migrations in `lib/db.ts` and `lib/migrations/`, unless the issue is about them.
- Authentication and session handling (`lib/auth.ts`, `lib/middleware.ts`, `proxy.ts`), unless the issue is about them.
- The coverage threshold in `vitest.config.mts`. It never goes below 70.
- CI workflows in `.github/workflows/`, unless the issue is about them.
- `public/app/`: a prebuilt Flutter web bundle. Never edit it by hand.
- Dependencies: do not add, remove or upgrade packages beyond what the issue needs.
- Never commit secrets, `.env*` files or database files (`data/*.db`).
