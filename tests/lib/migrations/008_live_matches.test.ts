import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createClient, type Client } from '@libsql/client';
import { migrations, runMigrations } from '@/lib/migrations';
import { liveMatches } from '@/lib/migrations/008_live_matches';
import { schemaSnapshot } from '../../helpers';

let db: Client;

/** A database at schema version 7, the schema before this migration. */
beforeEach(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'padel-008-test-'));
  db = createClient({ url: `file:${join(dir, 'test.db')}` });
  await runMigrations(db, migrations.slice(0, 7));
  await db.execute(
    `INSERT INTO users (id, username, username_key, email, password) VALUES (1, 'Alex', 'alex', 'alex@test.com', 'hash'),
     (2, 'Bob', 'bob', 'bob@test.com', 'hash')`
  );
});

afterEach(() => {
  db.close();
});

async function freshSchema(): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), 'padel-008-fresh-'));
  const fresh = createClient({ url: `file:${join(dir, 'test.db')}` });
  await runMigrations(fresh, migrations);
  const schema = await schemaSnapshot(fresh);
  fresh.close();
  return schema;
}

const INSERT = `INSERT INTO live_matches (scorer_id, client_key, partner_id, partner_name, opponent1_id, opponent1_name,
  opponent2_id, opponent2_name, state, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1)`;

describe('migration 008: live matches', () => {
  it('is the eighth shipped migration', () => {
    expect(migrations[7]).toBe(liveMatches);
    expect(liveMatches.version).toBe(8);
  });

  it('adds the live_matches table and indexes on a version 7 database, keeping existing data', async () => {
    expect(await runMigrations(db, migrations)).toEqual([8]);

    expect(await schemaSnapshot(db)).toEqual(await freshSchema());
    const users = await db.execute(`SELECT username FROM users ORDER BY id`);
    expect(users.rows.map((r) => r.username)).toEqual(['Alex', 'Bob']);
    const indexes = await db.execute(
      `SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'live_matches' AND sql IS NOT NULL ORDER BY name`
    );
    expect(indexes.rows.map((r) => r.name)).toEqual([
      'idx_live_matches_opponent1',
      'idx_live_matches_opponent2',
      'idx_live_matches_partner',
      'idx_live_matches_scorer_key',
      'idx_live_matches_updated',
    ]);
  });

  it('allows a key once per scorer and checks slots, key length and state', async () => {
    await runMigrations(db, migrations);
    await db.execute({ sql: INSERT, args: [1, 'k', 2, null, null, 'Guest A', null, 'Guest B', '{}'] });
    // Another scorer may use the same key.
    await db.execute({ sql: INSERT, args: [2, 'k', 1, null, null, 'Guest A', null, 'Guest B', '{}'] });
    await expect(
      db.execute({ sql: INSERT, args: [1, 'k', 2, null, null, 'Guest A', null, 'Guest B', '{}'] })
    ).rejects.toThrow(/UNIQUE/);
    // A slot must hold exactly one of id and name.
    await expect(
      db.execute({ sql: INSERT, args: [1, 'k2', 2, 'Bob', null, 'Guest A', null, 'Guest B', '{}'] })
    ).rejects.toThrow(/CHECK/);
    await expect(
      db.execute({ sql: INSERT, args: [1, 'k3', 2, null, null, null, null, 'Guest B', '{}'] })
    ).rejects.toThrow(/CHECK/);
    await expect(
      db.execute({ sql: INSERT, args: [1, '', 2, null, null, 'A', null, 'B', '{}'] })
    ).rejects.toThrow(/CHECK/);
    await expect(
      db.execute({ sql: INSERT, args: [1, 'x'.repeat(65), 2, null, null, 'A', null, 'B', '{}'] })
    ).rejects.toThrow(/CHECK/);
    await expect(
      db.execute({ sql: INSERT, args: [1, 'k4', 2, null, null, 'A', null, 'B', 'not json'] })
    ).rejects.toThrow(/CHECK/);
    const { rows } = await db.execute(`SELECT COUNT(*) AS n FROM live_matches`);
    expect(Number(rows[0].n)).toBe(2);
  });

  it('finishes the job when run again after failing part way through', async () => {
    // State after a failure: the table exists, the indexes are missing.
    await liveMatches.up(db);
    for (const name of ['scorer_key', 'partner', 'opponent1', 'opponent2', 'updated']) {
      await db.execute(`DROP INDEX idx_live_matches_${name}`);
    }

    await liveMatches.up(db);
    await liveMatches.up(db);

    await runMigrations(db, migrations);
    expect(await schemaSnapshot(db)).toEqual(await freshSchema());
  });
});
