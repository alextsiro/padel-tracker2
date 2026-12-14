import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createClient, type Client, type InStatement } from '@libsql/client';
import { migrations, runMigrations } from '@/lib/migrations';
import { initialSchema } from '@/lib/migrations/001_initial_schema';
import { usernameKey } from '@/lib/migrations/002_username_key';
import { findOrCreatePlayer, findUserByUsername } from '@/lib/players';
import { schemaSnapshot } from '../../helpers';

let db: Client;
let url: string;

/** A database at schema version 1: the schema before username_key existed. */
beforeEach(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'padel-002-test-'));
  url = `file:${join(dir, 'test.db')}`;
  db = createClient({ url });
  await runMigrations(db, [initialSchema]);
});

afterEach(() => {
  db.close();
});

async function addV1User(username: string, isGuest = 0): Promise<number> {
  const res = await db.execute({
    sql: `INSERT INTO users (username, email, password, is_guest) VALUES (?, ?, 'hash', ?)`,
    args: [username, `${encodeURIComponent(username)}-${Math.random()}@test.com`, isGuest],
  });
  return Number(res.lastInsertRowid);
}

async function keys(): Promise<[string, string | null][]> {
  const { rows } = await db.execute(`SELECT username, username_key FROM users ORDER BY id`);
  return rows.map((r) => [String(r.username), r.username_key === null ? null : String(r.username_key)]);
}

async function freshSchema(): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), 'padel-002-fresh-'));
  const fresh = createClient({ url: `file:${join(dir, 'test.db')}` });
  await runMigrations(fresh, migrations);
  const schema = await schemaSnapshot(fresh);
  fresh.close();
  return schema;
}

describe('migration 002: username key', () => {
  it('is the second shipped migration', () => {
    expect(migrations[1]).toBe(usernameKey);
    expect(usernameKey.version).toBe(2);
  });

  it('adds and fills the key for existing users on a version 1 database', async () => {
    await addV1User('Émile');
    await addV1User('  Ann   LEE ');
    await addV1User('bob', 1);

    // Version 2 and every later migration run.
    expect(await runMigrations(db, migrations)).toEqual(migrations.slice(1).map((m) => m.version));

    expect(await keys()).toEqual([
      ['Émile', 'émile'],
      ['  Ann   LEE ', 'ann lee'],
      ['bob', 'bob'],
    ]);
    expect(await schemaSnapshot(db)).toEqual(await freshSchema());
  });

  it('keeps existing users that share a key, and lookups pick the lowest id', async () => {
    const first = await addV1User('Émile');
    await addV1User('émile');
    await addV1User('ÉMILE', 1);

    await runMigrations(db, migrations);

    expect(await keys()).toEqual([
      ['Émile', 'émile'],
      ['émile', 'émile'],
      ['ÉMILE', 'émile'],
    ]);
    expect(await findUserByUsername(db, 'émile')).toMatchObject({ id: first });
    expect(await findOrCreatePlayer(db, 'ÉMILE', first)).toMatchObject({ id: first, created: false });
  });

  it('fills keys in several batches for many users', async () => {
    await db.batch(
      Array.from({ length: 450 }, (_, i) => ({
        sql: `INSERT INTO users (username, email, password) VALUES (?, ?, 'hash')`,
        args: [`Pläyer ${i}`, `p${i}@test.com`],
      })),
      'write'
    );
    const batchSpy = vi.spyOn(db, 'batch');
    await runMigrations(db, migrations);
    expect(batchSpy).toHaveBeenCalledTimes(3);
    const { rows } = await db.execute(
      `SELECT COUNT(*) AS n FROM users WHERE username_key = LOWER(username) AND username_key LIKE 'pläyer %'`
    );
    expect(Number(rows[0].n)).toBe(450);
  });

  it('finishes the job when run again after failing part way through', async () => {
    await addV1User('Émile');
    await addV1User('Zoë');
    // State after a failure: column added, one key filled, no index or trigger.
    await db.execute(`ALTER TABLE users ADD COLUMN username_key TEXT`);
    await db.execute(`UPDATE users SET username_key = 'émile' WHERE username = 'Émile'`);

    await usernameKey.up(db);
    await usernameKey.up(db);

    expect(await keys()).toEqual([
      ['Émile', 'émile'],
      ['Zoë', 'zoë'],
    ]);
    await runMigrations(db, migrations);
    expect(await schemaSnapshot(db)).toEqual(await freshSchema());
  });

  it('lets two instances run it at the same time', async () => {
    await addV1User('Émile');
    const other = createClient({ url });
    try {
      await Promise.all([usernameKey.up(db), usernameKey.up(other)]);
    } finally {
      other.close();
    }
    expect(await keys()).toEqual([['Émile', 'émile']]);
  });

  it('surfaces an ALTER failure that is not a concurrent add', async () => {
    const failing = {
      execute: vi.fn(async (stmt: InStatement) => {
        if (typeof stmt === 'string' && stmt.startsWith('ALTER TABLE')) throw new Error('disk full');
        return db.execute(stmt);
      }),
    } as unknown as Client;
    await expect(usernameKey.up(failing)).rejects.toThrow('disk full');
  });

  it('refuses a user inserted without a key once applied', async () => {
    await runMigrations(db, migrations);
    await expect(addV1User('Late')).rejects.toThrow('users.username_key is required');
  });
});
