import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createClient, type Client, type InStatement } from '@libsql/client';
import { migrations, runMigrations } from '@/lib/migrations';
import { initialSchema } from '@/lib/migrations/001_initial_schema';
import { usernameKey } from '@/lib/migrations/002_username_key';
import { matchClientId } from '@/lib/migrations/004_match_client_id';
import { schemaSnapshot } from '../../helpers';

let db: Client;
let url: string;

/** A database at schema version 2, so migrations 3 and 4 both run on it. */
beforeEach(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'padel-004-test-'));
  url = `file:${join(dir, 'test.db')}`;
  db = createClient({ url });
  await runMigrations(db, [initialSchema, usernameKey]);
  await db.execute(
    `INSERT INTO users (id, username, username_key, email, password) VALUES (1, 'Alex', 'alex', 'alex@test.com', 'hash'),
     (2, 'Bob', 'bob', 'bob@test.com', 'hash')`
  );
});

afterEach(() => {
  db.close();
});

async function addV2Match(createdBy: number): Promise<number> {
  const res = await db.execute({
    sql: `INSERT INTO matches (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by)
          VALUES ('A', 'B', 'C', 'D', 2, 1, ?)`,
    args: [createdBy],
  });
  return Number(res.lastInsertRowid);
}

async function addKeyedMatch(createdBy: number, clientId: string | null): Promise<void> {
  await db.execute({
    sql: `INSERT INTO matches (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by, client_id)
          VALUES ('A', 'B', 'C', 'D', 2, 1, ?, ?)`,
    args: [createdBy, clientId],
  });
}

async function freshSchema(): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), 'padel-004-fresh-'));
  const fresh = createClient({ url: `file:${join(dir, 'test.db')}` });
  await runMigrations(fresh, migrations);
  const schema = await schemaSnapshot(fresh);
  fresh.close();
  return schema;
}

describe('migration 004: match client id', () => {
  it('is the fourth shipped migration', () => {
    expect(migrations[3]).toBe(matchClientId);
    expect(matchClientId.version).toBe(4);
  });

  it('adds the column and unique index on a version 2 database, keeping matches', async () => {
    const id = await addV2Match(1);

    // Migration 3 and every later one run.
    expect(await runMigrations(db, migrations)).toEqual(migrations.slice(2).map((m) => m.version));

    const { rows } = await db.execute(`SELECT id, client_id FROM matches`);
    expect(rows.map((r) => [Number(r.id), r.client_id])).toEqual([[id, null]]);
    expect(await schemaSnapshot(db)).toEqual(await freshSchema());
  });

  it('allows one key per user and any number of matches without a key', async () => {
    await runMigrations(db, migrations);
    await addKeyedMatch(1, null);
    await addKeyedMatch(1, null);
    await addKeyedMatch(1, 'k');
    await addKeyedMatch(2, 'k');
    await expect(addKeyedMatch(1, 'k')).rejects.toThrow(/UNIQUE/);
    const { rows } = await db.execute(`SELECT COUNT(*) AS n FROM matches`);
    expect(Number(rows[0].n)).toBe(4);
  });

  it('finishes the job when run again after failing part way through', async () => {
    // State after a failure: column added, no index yet.
    await db.execute(`ALTER TABLE matches ADD COLUMN client_id TEXT`);

    await matchClientId.up(db);
    await matchClientId.up(db);

    await runMigrations(db, migrations);
    expect(await schemaSnapshot(db)).toEqual(await freshSchema());
  });

  it('lets two instances run it at the same time', async () => {
    const other = createClient({ url });
    try {
      await Promise.all([matchClientId.up(db), matchClientId.up(other)]);
    } finally {
      other.close();
    }
    await runMigrations(db, migrations);
    expect(await schemaSnapshot(db)).toEqual(await freshSchema());
  });

  it('surfaces an ALTER failure that is not a concurrent add', async () => {
    const failing = {
      execute: vi.fn(async (stmt: InStatement) => {
        if (typeof stmt === 'string' && stmt.startsWith('ALTER TABLE')) throw new Error('disk full');
        return db.execute(stmt);
      }),
    } as unknown as Client;
    await expect(matchClientId.up(failing)).rejects.toThrow('disk full');
  });
});
