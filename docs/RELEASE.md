# Release checklist

Run through this list before tagging a release. Production is the Vercel project at https://padel-tracker-rang-rho.vercel.app, which deploys every push to `main` ([Deploying on Vercel](DEPLOYMENT.md#deploying-on-vercel)). A tag therefore marks a commit that is already live and has passed the checks below; it does not trigger a deploy.

Copy the list into the release issue or pull request and tick each item. Never paste secret values (tokens, `JWT_SECRET`) into it, only variable names.

## 1. Quality gate on the release commit

GitHub Actions is switched off for this repository, so the CI checks do not run on GitHub. Run the same commands as `.github/workflows/ci.yml` yourself, on a clean checkout of the commit you will tag (normally the head of `main`), with Node.js 22:

```bash
git fetch origin && git checkout --detach origin/main
npm ci
npm run test:coverage   # all tests pass, coverage >= 70%
npm run lint
npm run typecheck
npm run build
# API end-to-end, as the e2e job does: fresh secret, throwaway database and log folder
E2E_DIR="$(mktemp -d)"
JWT_SECRET="$(openssl rand -base64 48 | tr -d '\n')" \
E2E_DB_PATH="$E2E_DIR/padel.db" E2E_LOG_DIR="$E2E_DIR" \
ALLOWED_ORIGINS=http://e2e-client.test \
npm run test:e2e
```

- [ ] `npm run test:coverage` passes and coverage is at or above 70% (note the numbers)
- [ ] `npm run lint` passes
- [ ] `npm run typecheck` passes
- [ ] `npm run build` passes
- [ ] `npm run test:e2e` passes
- [ ] If `garmin/` changed since the last release: the **Garmin watch app** job passed (it needs the Connect IQ SDK; see [TESTING.md](agents/TESTING.md#ci) and `garmin/README.md`)

When GitHub Actions is switched on again, a green CI run on the release commit replaces this step.

## 2. Database

- [ ] A fresh backup of the production database exists, outside the repository ([Back up](DEPLOYMENT.md#back-up))
- [ ] Migrations are applied: `npm run db:migrate` against the production database lists every migration in `lib/migrations/` as applied, and the URL it prints is the Turso one, not `file:./data/padel.db` ([Run the migrations](DEPLOYMENT.md#4-run-the-migrations))

## 3. Production environment

In the Vercel project, **Settings → Environment Variables**, Production environment ([Environment variables](DEPLOYMENT.md#environment-variables)):

- [ ] `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` are set
- [ ] `JWT_SECRET` is set and at least 32 characters long
- [ ] `ALLOWED_ORIGINS` is set to the origins of every client on another host, or deliberately left unset because there is none
- [ ] The latest production deployment was built after the last variable change (otherwise redeploy)
- [ ] The production deployment for the release commit finished (**Deployments** tab) and the home page loads

## 4. Smoke test on the live site

On https://padel-tracker-rang-rho.vercel.app, as in [Smoke test](DEPLOYMENT.md#6-smoke-test) (use a throwaway test account, not a real person's email):

- [ ] Register a test account at `/register`
- [ ] Log out and log in again at `/login`
- [ ] Record a match at `/matches/new` and see it in `/matches`
- [ ] Open `/scoreboard` and check the leaderboard includes the match
- [ ] The runtime logs (**Logs** tab) show no `JWT_SECRET` or database errors for these requests

## 5. Tag the release

Versions follow `vX.Y.Z` ([semantic versioning](https://semver.org)): raise Z for fixes only, Y for new features, X for breaking changes (for example an API change the Garmin app or the Flutter client cannot handle). The first release is `v1.0.0`.

```bash
git fetch origin
git tag -a vX.Y.Z origin/main -m "vX.Y.Z"   # the commit checked above
git push origin vX.Y.Z
```

- [ ] The tag points at the commit that passed steps 1 to 4
- [ ] Optional: a GitHub release for the tag lists the merged pull requests since the previous tag
