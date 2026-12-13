import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createClient, type Client } from '@libsql/client';
import { migrations, runMigrations, type Migration } from '@/lib/migrations';

let db: Client;

beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), 'padel-migrations-test-'));
  db = createClient({ url: `file:${join(dir, 'test.db')}` });
});

afterEach(() => {
  db.close();
});

/** A migration that creates table `t<version>`, recording each call in `log`. */
function tableMigration(version: number, log: string[]): Migration {
  return {
    version,
    name: `create t${version}`,
    async up(client) {
      log.push(`up ${version}`);
      await client.execute(`CREATE TABLE t${version} (id INTEGER PRIMARY KEY)`);
    },
  };
}

async function recorded(client: Client): Promise<number[]> {
  const res = await client.execute(`SELECT version FROM schema_migrations ORDER BY version`);
  return res.rows.map((r) => Number(r.version));
}

describe('migration list', () => {
  it('numbers the shipped migrations 1, 2, 3, ... with unique names', () => {
    expect(migrations.map((m) => m.version)).toEqual(migrations.map((_, i) => i + 1));
    expect(new Set(migrations.map((m) => m.name)).size).toBe(migrations.length);
  });
});

describe('runMigrations', () => {
  it('runs pending migrations in order and records each one', async () => {
    const log: string[] = [];
    const list = [tableMigration(1, log), tableMigration(2, log)];

    expect(await runMigrations(db, list)).toEqual([1, 2]);
    expect(log).toEqual(['up 1', 'up 2']);
    expect(await recorded(db)).toEqual([1, 2]);
    const names = await db.execute(`SELECT name FROM schema_migrations ORDER BY version`);
    expect(names.rows.map((r) => String(r.name))).toEqual(['create t1', 'create t2']);
  });

  it('runs only migrations that are not recorded yet', async () => {
    const log: string[] = [];
    await runMigrations(db, [tableMigration(1, log)]);
    expect(await runMigrations(db, [tableMigration(1, log), tableMigration(2, log)])).toEqual([2]);
    expect(await runMigrations(db, [tableMigration(1, log), tableMigration(2, log)])).toEqual([]);
    expect(log).toEqual(['up 1', 'up 2']);
  });

  it('records a migration without running it when isApplied says it is in place', async () => {
    const up = vi.fn();
    const isApplied = vi.fn().mockResolvedValue(true);
    expect(await runMigrations(db, [{ version: 1, name: 'baseline', up, isApplied }])).toEqual([1]);
    expect(isApplied).toHaveBeenCalledWith(db);
    expect(up).not.toHaveBeenCalled();
    expect(await recorded(db)).toEqual([1]);

    // Once recorded, neither is called again.
    await runMigrations(db, [{ version: 1, name: 'baseline', up, isApplied }]);
    expect(isApplied).toHaveBeenCalledTimes(1);
  });

  it('runs a migration whose isApplied returns false', async () => {
    const log: string[] = [];
    const m = { ...tableMigration(1, log), isApplied: vi.fn().mockResolvedValue(false) };
    await runMigrations(db, [m]);
    expect(log).toEqual(['up 1']);
  });

  it('stops at a failing migration without recording it or later ones', async () => {
    const log: string[] = [];
    const failing: Migration = {
      version: 2,
      name: 'fails',
      up: vi.fn().mockRejectedValue(new Error('boom')),
    };
    await expect(runMigrations(db, [tableMigration(1, log), failing, tableMigration(3, log)])).rejects.toThrow(
      'boom'
    );
    expect(log).toEqual(['up 1']);
    expect(await recorded(db)).toEqual([1]);

    // The next run retries from the failed migration.
    const fixed = tableMigration(2, log);
    expect(await runMigrations(db, [tableMigration(1, log), fixed, tableMigration(3, log)])).toEqual([2, 3]);
    expect(await recorded(db)).toEqual([1, 2, 3]);
  });

  it.each([
    ['does not start at 1', [2]],
    ['has a gap', [1, 3]],
    ['is out of order', [2, 1]],
    ['repeats a version', [1, 1]],
  ])('rejects a list that %s before touching the database', async (_label, versions) => {
    const log: string[] = [];
    const list = versions.map((v) => tableMigration(v, log));
    await expect(runMigrations(db, list)).rejects.toThrow(/expected \d/);
    expect(log).toEqual([]);
    const tables = await db.execute(`SELECT name FROM sqlite_master WHERE name='schema_migrations'`);
    expect(tables.rows).toHaveLength(0);
  });

  it('ignores versions recorded by newer code', async () => {
    const log: string[] = [];
    await runMigrations(db, [tableMigration(1, log), tableMigration(2, log)]);
    expect(await runMigrations(db, [tableMigration(1, log)])).toEqual([]);
    expect(await recorded(db)).toEqual([1, 2]);
  });
});
