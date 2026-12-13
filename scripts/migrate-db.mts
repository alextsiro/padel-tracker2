// Apply pending schema migrations to the configured database and print the
// result. The app runs the same migrations on its first database call, so
// this is only needed to migrate ahead of a deploy or to inspect the state.
// Usage: npm run db:migrate (reads TURSO_DATABASE_URL / TURSO_AUTH_TOKEN from
// the shell or from .env.local / .env in the current directory, like Next.js).
import { getDb } from '../lib/db';
import { loadMigrateEnv } from '../lib/migrate-env';

async function main() {
  // Must run before getDb(): lib/db.ts reads process.env on first use.
  const target = loadMigrateEnv(process.cwd());
  const token = target.hasAuthToken ? ' (with TURSO_AUTH_TOKEN)' : '';
  console.log(`Migrating ${target.displayUrl}${token}`);
  const db = await getDb();
  const res = await db.execute('SELECT version, name, applied_at FROM schema_migrations ORDER BY version');
  for (const r of res.rows) {
    console.log(`${r.version}  ${r.name}  (applied ${r.applied_at})`);
  }
  db.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
