import type { Client } from '@libsql/client';
import type { Migration } from './types';

const CREATE_SCHEMA_MIGRATIONS = `CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
)`;

function checkOrder(list: readonly Migration[]): void {
  list.forEach((m, i) => {
    if (m.version !== i + 1) {
      throw new Error(
        `Migration "${m.name}" has version ${m.version}; expected ${i + 1} (versions start at 1 and have no gaps)`
      );
    }
  });
}

/**
 * Bring the database up to the latest migration in `list` and return the
 * versions handled in this call (run, or recorded because `isApplied` found
 * them already in place). Each migration is recorded only after it succeeds,
 * so a failure stops the run and the next call retries from that migration.
 * Recording uses INSERT OR IGNORE so two instances starting together do not
 * fail on the same version.
 */
export async function runMigrations(client: Client, list: readonly Migration[]): Promise<number[]> {
  checkOrder(list);
  await client.execute(CREATE_SCHEMA_MIGRATIONS);
  const res = await client.execute(`SELECT version FROM schema_migrations`);
  const applied = new Set(res.rows.map((r) => Number(r.version)));

  const handled: number[] = [];
  for (const m of list) {
    if (applied.has(m.version)) continue;
    if (!(m.isApplied && (await m.isApplied(client)))) {
      await m.up(client);
    }
    await client.execute({
      sql: `INSERT OR IGNORE INTO schema_migrations (version, name) VALUES (?, ?)`,
      args: [m.version, m.name],
    });
    handled.push(m.version);
  }
  return handled;
}
