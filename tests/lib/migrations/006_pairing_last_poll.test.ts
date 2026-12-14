import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createClient, type Client, type InStatement } from '@libsql/client';
import { migrations, runMigrations } from '@/lib/migrations';
import { pairingLastPoll } from '@/lib/migrations/006_pairing_last_poll';
import { schemaSnapshot } from '../../helpers';

let db: Client;
let url: string;

/** A database at schema version 5, the schema before this migration, with one pairing. */
beforeEach(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'padel-006-test-'));
  url = `file:${join(dir, 'test.db')}`;
  db = createClient({ url });
  await runMigrations(db, migrations.slice(0, 5));
  await db.execute(
    `INSERT INTO device_pairings (device_code_hash, user_code, status, created_at, expires_at)
     VALUES ('h', 'ABCDEF', 'pending', 1, 2)`
  );
});

afterEach(() => {
  db.close();
});

/** The schema of a new database after `list` (by default every migration). */
async function freshSchema(list = migrations): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), 'padel-006-fresh-'));
  const fresh = createClient({ url: `file:${join(dir, 'test.db')}` });
  await runMigrations(fresh, list);
  const schema = await schemaSnapshot(fresh);
  fresh.close();
  return schema;
}

describe('migration 006: pairing last poll', () => {
  it('is the sixth shipped migration', () => {
    expect(migrations[5]).toBe(pairingLastPoll);
    expect(pairingLastPoll.version).toBe(6);
  });

  it('adds a null last_polled_at to existing pairings on a version 5 database', async () => {
    expect(await runMigrations(db, migrations)).toEqual(migrations.slice(5).map((m) => m.version));
    const { rows } = await db.execute(`SELECT user_code, last_polled_at FROM device_pairings`);
    expect(rows.map((r) => [r.user_code, r.last_polled_at])).toEqual([['ABCDEF', null]]);
    expect(await schemaSnapshot(db)).toEqual(await freshSchema());
  });

  it('can run again', async () => {
    await pairingLastPoll.up(db);
    await pairingLastPoll.up(db);
    await runMigrations(db, migrations);
    expect(await schemaSnapshot(db)).toEqual(await freshSchema());
  });

  it('lets two instances run it at the same time', async () => {
    const other = createClient({ url });
    try {
      await Promise.all([pairingLastPoll.up(db), pairingLastPoll.up(other)]);
    } finally {
      other.close();
    }
    expect(await schemaSnapshot(db)).toEqual(await freshSchema(migrations.slice(0, 6)));
  });

  it('surfaces an ALTER failure that is not a concurrent add', async () => {
    const failing = {
      execute: vi.fn(async (stmt: InStatement) => {
        if (typeof stmt === 'string' && stmt.startsWith('ALTER TABLE')) throw new Error('disk full');
        return db.execute(stmt);
      }),
    } as unknown as Client;
    await expect(pairingLastPoll.up(failing)).rejects.toThrow('disk full');
  });
});
