// Apply pending schema migrations to the configured database and print the
// result. The app runs the same migrations on its first database call, so
// this is only needed to migrate ahead of a deploy or to inspect the state.
// Usage: npm run db:migrate (reads TURSO_DATABASE_URL / TURSO_AUTH_TOKEN).
import { getDb } from '../lib/db';

async function main() {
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
