import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createClient, type Client } from '@libsql/client';
import { migrations, runMigrations } from '@/lib/migrations';
import { devices } from '@/lib/migrations/005_devices';
import { schemaSnapshot } from '../../helpers';

let db: Client;

/** A database at schema version 4, the schema before this migration. */
beforeEach(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'padel-005-test-'));
  db = createClient({ url: `file:${join(dir, 'test.db')}` });
  await runMigrations(db, migrations.slice(0, 4));
  await db.execute(
    `INSERT INTO users (id, username, username_key, email, password) VALUES (1, 'Alex', 'alex', 'alex@test.com', 'hash')`
  );
  await db.execute(
    `INSERT INTO device_pairings (device_code_hash, user_code, user_id, status, created_at, expires_at)
     VALUES ('h', 'ABCDEF', 1, 'collected', 1, 2)`
  );
});

afterEach(() => {
  db.close();
});

async function freshSchema(): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), 'padel-005-fresh-'));
  const fresh = createClient({ url: `file:${join(dir, 'test.db')}` });
  await runMigrations(fresh, migrations);
  const schema = await schemaSnapshot(fresh);
  fresh.close();
  return schema;
}

describe('migration 005: devices', () => {
  it('is the fifth shipped migration', () => {
    expect(migrations[4]).toBe(devices);
    expect(devices.version).toBe(5);
  });

  it('adds the devices table and indexes on a version 4 database, keeping existing data', async () => {
    expect(await runMigrations(db, migrations)).toEqual(migrations.slice(4).map((m) => m.version));

    expect(await schemaSnapshot(db)).toEqual(await freshSchema());
    const users = await db.execute(`SELECT username FROM users`);
    expect(users.rows.map((r) => r.username)).toEqual(['Alex']);
    const pairings = await db.execute(`SELECT status FROM device_pairings`);
    expect(pairings.rows.map((r) => r.status)).toEqual(['collected']);
    // Pairings collected before the migration got no device row: their
    // tokens have no jti and are refused until the watch pairs again.
    const rows = await db.execute(`SELECT COUNT(*) AS n FROM devices`);
    expect(Number(rows.rows[0].n)).toBe(0);
  });

  it('stores devices with a unique text id', async () => {
    await runMigrations(db, migrations);
    await db.execute(`INSERT INTO devices (id, user_id, created_at, expires_at) VALUES ('d1', 1, 1, 2)`);
    await expect(
      db.execute(`INSERT INTO devices (id, user_id, created_at, expires_at) VALUES ('d1', 1, 3, 4)`)
    ).rejects.toThrow(/UNIQUE|PRIMARY KEY/);
    const { rows } = await db.execute(`SELECT id, last_seen_at FROM devices`);
    expect(rows.map((r) => [r.id, r.last_seen_at])).toEqual([['d1', null]]);
  });

  it('finishes the job when run again after failing part way through', async () => {
    // State after a failure: table created, indexes missing.
    await db.execute(
      `CREATE TABLE devices (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL,
       expires_at INTEGER NOT NULL, last_seen_at INTEGER, FOREIGN KEY (user_id) REFERENCES users(id))`
    );

    await devices.up(db);
    await devices.up(db);

    await runMigrations(db, migrations);
    expect(await schemaSnapshot(db)).toEqual(await freshSchema());
  });
});
