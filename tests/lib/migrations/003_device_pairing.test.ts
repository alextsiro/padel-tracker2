import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createClient, type Client } from '@libsql/client';
import { migrations, runMigrations } from '@/lib/migrations';
import { initialSchema } from '@/lib/migrations/001_initial_schema';
import { usernameKey } from '@/lib/migrations/002_username_key';
import { devicePairing } from '@/lib/migrations/003_device_pairing';
import { schemaSnapshot } from '../../helpers';

let db: Client;

/** A database at schema version 2: the schema before device pairing existed. */
beforeEach(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'padel-003-test-'));
  db = createClient({ url: `file:${join(dir, 'test.db')}` });
  await runMigrations(db, [initialSchema, usernameKey]);
});

afterEach(() => {
  db.close();
});

async function freshSchema(): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), 'padel-003-fresh-'));
  const fresh = createClient({ url: `file:${join(dir, 'test.db')}` });
  await runMigrations(fresh, migrations);
  const schema = await schemaSnapshot(fresh);
  fresh.close();
  return schema;
}

async function tables(): Promise<string[]> {
  const { rows } = await db.execute(`SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`);
  return rows.map((r) => String(r.name));
}

describe('migration 003: device pairing', () => {
  it('is the third shipped migration', () => {
    expect(migrations[2]).toBe(devicePairing);
    expect(devicePairing.version).toBe(3);
  });

  it('adds device_pairings and rate_limits to a version 2 database, keeping users', async () => {
    await db.execute(
      `INSERT INTO users (username, username_key, email, password) VALUES ('Alex', 'alex', 'alex@test.com', 'hash')`
    );
    expect(await tables()).not.toContain('device_pairings');

    // Version 3 and every later migration run.
    expect(await runMigrations(db, migrations)).toEqual(migrations.slice(2).map((m) => m.version));

    expect(await tables()).toEqual(expect.arrayContaining(['device_pairings', 'rate_limits']));
    expect(await schemaSnapshot(db)).toEqual(await freshSchema());
    const { rows } = await db.execute(`SELECT username FROM users`);
    expect(rows.map((r) => String(r.username))).toEqual(['Alex']);
  });

  it('enforces the pairing constraints', async () => {
    await runMigrations(db, migrations);
    const insert = (hash: string, code: string, status = 'pending') =>
      db.execute({
        sql: `INSERT INTO device_pairings (device_code_hash, user_code, status, created_at, expires_at)
              VALUES (?, ?, ?, 0, 600000)`,
        args: [hash, code, status],
      });
    await insert('h1', 'ABCDEF');
    const { rows } = await db.execute(`SELECT user_id, status FROM device_pairings`);
    expect(rows[0]).toMatchObject({ user_id: null, status: 'pending' });
    await expect(insert('h1', 'GHJKLM')).rejects.toThrow('UNIQUE');
    await expect(insert('h2', 'ABCDEF')).rejects.toThrow('UNIQUE');
    await expect(insert('h3', 'NPQRST', 'bogus')).rejects.toThrow('CHECK');
  });

  it('can run again after failing part way through', async () => {
    // State after a failure: one table created, nothing else.
    await db.execute(
      `CREATE TABLE rate_limits (key TEXT NOT NULL, window_start INTEGER NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (key, window_start))`
    );
    await devicePairing.up(db);
    await devicePairing.up(db);
    await runMigrations(db, migrations);
    expect(await schemaSnapshot(db)).toEqual(await freshSchema());
  });
});
