import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createClient, type Client, type InStatement } from '@libsql/client';
import { migrations, runMigrations } from '@/lib/migrations';
import { guestOwner } from '@/lib/migrations/007_guest_owner';
import { schemaSnapshot } from '../../helpers';

let db: Client;
let url: string;

const USERS = [
  [1, 'Alex', 'alex', 'alex@test.com', 0],
  [2, 'Bea', 'bea', 'bea@test.com', 0],
  [3, 'Guest 1', 'guest 1', 'guest+guest-1@players.local', 1],
  [4, 'Dana', 'dana', 'guest+dana@players.local', 1],
] as const;

/**
 * A database at schema version 6, the schema before this migration: four
 * users (two registered, two guests), one match with its links and a paired
 * device. User 5 existed and was deleted, so the AUTOINCREMENT counter is 5.
 */
beforeEach(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'padel-007-test-'));
  url = `file:${join(dir, 'test.db')}`;
  db = createClient({ url });
  await runMigrations(db, migrations.slice(0, 6));
  for (const [id, username, key, email, isGuest] of USERS) {
    await db.execute({
      sql: `INSERT INTO users (id, username, username_key, email, password, is_guest, created_at)
            VALUES (?, ?, ?, ?, 'hash', ?, '2026-01-02 03:04:05')`,
      args: [id, username, key, email, isGuest],
    });
  }
  await db.execute(
    `INSERT INTO users (id, username, username_key, email, password) VALUES (5, 'Gone', 'gone', 'gone@test.com', 'h')`
  );
  await db.execute(`DELETE FROM users WHERE id = 5`);
  await db.execute(
    `INSERT INTO matches (id, team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by)
     VALUES (1, 'Alex', 'Guest 1', 'Bea', 'Dana', 2, 1, 1)`
  );
  await db.execute(
    `INSERT INTO match_players (match_id, user_id, team, position) VALUES (1, 1, 1, 1), (1, 3, 1, 2), (1, 2, 2, 1), (1, 4, 2, 2)`
  );
  await db.execute(`INSERT INTO devices (id, user_id, created_at, expires_at) VALUES ('dev-1', 2, 1, 2)`);
});

afterEach(() => {
  db.close();
});

async function freshSchema(list = migrations): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), 'padel-007-fresh-'));
  const fresh = createClient({ url: `file:${join(dir, 'test.db')}` });
  await runMigrations(fresh, list);
  const schema = await schemaSnapshot(fresh);
  fresh.close();
  return schema;
}

async function usersTable(client: Client) {
  const { rows } = await client.execute(
    `SELECT id, username, username_key, email, password, is_guest, created_at, guest_owner_id FROM users ORDER BY id`
  );
  return rows.map((r) => ({ ...r }));
}

async function insertGuest(client: Client, username: string, email: string, owner: number | null) {
  return client.execute({
    sql: `INSERT INTO users (username, username_key, email, password, is_guest, guest_owner_id)
          VALUES (?, ?, ?, 'x', 1, ?)`,
    args: [username, username.toLowerCase(), email, owner],
  });
}

describe('migration 007: guest owner', () => {
  it('is the seventh shipped migration', () => {
    expect(migrations[6]).toBe(guestOwner);
    expect(guestOwner.version).toBe(7);
  });

  it('keeps every user, link and device of a version 6 database, with no guest owner', async () => {
    expect(await runMigrations(db, migrations)).toEqual(migrations.slice(6).map((m) => m.version));
    expect(await usersTable(db)).toEqual(
      USERS.map(([id, username, key, email, isGuest]) => ({
        id,
        username,
        username_key: key,
        email,
        password: 'hash',
        is_guest: isGuest,
        created_at: '2026-01-02 03:04:05',
        guest_owner_id: null,
      }))
    );
    const links = await db.execute(`SELECT user_id FROM match_players ORDER BY team, position`);
    expect(links.rows.map((r) => Number(r.user_id))).toEqual([1, 3, 2, 4]);
    const joined = await db.execute(
      `SELECT u.username FROM match_players mp JOIN users u ON u.id = mp.user_id ORDER BY mp.team, mp.position`
    );
    expect(joined.rows.map((r) => r.username)).toEqual(['Alex', 'Guest 1', 'Bea', 'Dana']);
    expect((await db.execute(`SELECT user_id FROM devices`)).rows[0].user_id).toBe(2);
    expect((await db.execute(`PRAGMA foreign_key_check`)).rows).toEqual([]);
    expect((await db.execute(`PRAGMA foreign_keys`)).rows[0].foreign_keys).toBe(1);
    expect(await schemaSnapshot(db)).toEqual(await freshSchema());
  });

  it('keeps the id counter, so a deleted id is never reused', async () => {
    await runMigrations(db, migrations);
    const res = await insertGuest(db, 'New Guest', 'guest+1+new-guest@players.local', 1);
    expect(Number(res.lastInsertRowid)).toBe(6);
  });

  it('lets two accounts have a guest of the same name, and keeps other names unique', async () => {
    await runMigrations(db, migrations);
    await insertGuest(db, 'Guest 1', 'guest+1+guest-1@players.local', 1);
    await insertGuest(db, 'Guest 1', 'guest+2+guest-1@players.local', 2);
    const { rows } = await db.execute(`SELECT COUNT(*) AS n FROM users WHERE username = 'Guest 1'`);
    expect(Number(rows[0].n)).toBe(3);

    // Without an owner the name stays unique, as before.
    await expect(insertGuest(db, 'Guest 1', 'guest+other@players.local', null)).rejects.toThrow(
      /UNIQUE constraint failed: users\.username/
    );
    // Emails stay unique for everyone.
    await expect(insertGuest(db, 'Guest X', 'guest+1+guest-1@players.local', 2)).rejects.toThrow(
      /UNIQUE constraint failed: users\.email/
    );
    // A guest owner must be a user.
    await expect(insertGuest(db, 'Guest 9', 'guest+999+guest-9@players.local', 999)).rejects.toThrow(/FOREIGN KEY/);
    // The name key is still required.
    await expect(
      db.execute(`INSERT INTO users (username, email, password) VALUES ('NoKey', 'nokey@test.com', 'x')`)
    ).rejects.toThrow('users.username_key is required');
  });

  it('can run again', async () => {
    await guestOwner.up(db);
    await insertGuest(db, 'Guest 1', 'guest+1+guest-1@players.local', 1);
    await guestOwner.up(db);
    await runMigrations(db, migrations);
    const { rows } = await db.execute(`SELECT guest_owner_id FROM users WHERE email = 'guest+1+guest-1@players.local'`);
    expect(rows[0].guest_owner_id).toBe(1);
    expect(await schemaSnapshot(db)).toEqual(await freshSchema());
  });

  it('lets two instances run it at the same time', async () => {
    const other = createClient({ url });
    try {
      await Promise.all([guestOwner.up(db), guestOwner.up(other)]);
    } finally {
      other.close();
    }
    expect(await usersTable(db)).toHaveLength(USERS.length);
    expect(await schemaSnapshot(db)).toEqual(await freshSchema(migrations.slice(0, 7)));
  });

  it('does not rebuild a table that another instance rebuilt after the check', async () => {
    await guestOwner.up(db);
    await insertGuest(db, 'Guest 1', 'guest+1+guest-1@players.local', 1);
    // An instance that checked before the rebuild: the column looks missing.
    const stale = {
      execute: vi.fn(async (stmt: InStatement) => {
        if (typeof stmt === 'string' && stmt.startsWith('PRAGMA table_info') && stale.execute.mock.calls.length === 1) {
          const real = await db.execute(stmt);
          return { ...real, rows: real.rows.filter((r) => r.name !== 'guest_owner_id') };
        }
        return db.execute(stmt);
      }),
      migrate: (stmts: InStatement[]) => db.migrate(stmts),
    };
    await guestOwner.up(stale as unknown as Client);
    const { rows } = await db.execute(`SELECT guest_owner_id FROM users WHERE email = 'guest+1+guest-1@players.local'`);
    expect(rows[0].guest_owner_id).toBe(1);
  });

  it('surfaces a rebuild failure and leaves the old table untouched', async () => {
    const failing = {
      execute: (stmt: InStatement) => db.execute(stmt),
      migrate: vi.fn(async () => {
        throw new Error('disk full');
      }),
    } as unknown as Client;
    await expect(guestOwner.up(failing)).rejects.toThrow('disk full');
    const info = await db.execute(`PRAGMA table_info(users)`);
    expect(info.rows.map((r) => r.name)).not.toContain('guest_owner_id');
  });

  it('rolls the whole rebuild back when a statement fails part way', async () => {
    // A stray users_new with a row is dropped first; a failing copy must not
    // leave the database half rebuilt.
    await db.execute(`CREATE TABLE users_new (id INTEGER PRIMARY KEY)`);
    const failing = {
      execute: (stmt: InStatement) => db.execute(stmt),
      migrate: (stmts: InStatement[]) =>
        db.migrate(stmts.map((s) => (typeof s === 'string' && s.startsWith('DROP TABLE users') && !s.includes('IF EXISTS') ? 'SELECT * FROM no_such_table' : s))),
    } as unknown as Client;
    await expect(guestOwner.up(failing)).rejects.toThrow(/no_such_table/);
    expect(await usersTable(db).catch((e: Error) => e.message)).toMatch(/no such column: guest_owner_id/);
    expect((await db.execute(`SELECT COUNT(*) AS n FROM users`)).rows[0].n).toBe(USERS.length);
    expect((await db.execute(`SELECT name FROM sqlite_master WHERE name = 'users_new'`)).rows).toHaveLength(1);
    // A normal run afterwards completes.
    await guestOwner.up(db);
    expect(await usersTable(db)).toHaveLength(USERS.length);
  });

  it('refuses a users table with other columns than it copies, changing nothing', async () => {
    await db.execute(`ALTER TABLE users ADD COLUMN nickname TEXT`);
    await db.execute(`UPDATE users SET nickname = 'Al' WHERE id = 1`);
    const before = await schemaSnapshot(db);
    await expect(guestOwner.up(db)).rejects.toThrow(
      /Migration 7 \(guest owner\) stopped without changing anything: users has columns \[.*nickname.*\]/
    );
    expect(await schemaSnapshot(db)).toEqual(before);
    expect((await db.execute(`SELECT nickname FROM users WHERE id = 1`)).rows[0].nickname).toBe('Al');
    expect(await runMigrations(db, migrations).catch((e: Error) => e.message)).toMatch(/stopped without changing/);
    expect((await db.execute(`SELECT version FROM schema_migrations WHERE version = 7`)).rows).toEqual([]);
  });

  it('refuses a users table missing a column it copies', async () => {
    await db.execute(`DROP TRIGGER users_username_key_required`);
    await db.execute(`DROP INDEX idx_users_username_key`);
    await db.execute(`ALTER TABLE users DROP COLUMN username_key`);
    await expect(guestOwner.up(db)).rejects.toThrow(/expected exactly \[created_at, email, id, is_guest, password, username, username_key\]/);
    expect((await db.execute(`SELECT COUNT(*) AS n FROM users`)).rows[0].n).toBe(USERS.length);
  });
});
