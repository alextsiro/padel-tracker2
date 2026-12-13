import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { ensureLocalDbDir, localDbPath } from '../../lib/db-path';

describe('localDbPath', () => {
  it('returns relative file: paths as written', () => {
    expect(localDbPath('file:./data/padel.db')).toBe('./data/padel.db');
    expect(localDbPath('file:data/padel.db')).toBe('data/padel.db');
  });

  it('returns absolute paths with one or three slashes', () => {
    expect(localDbPath('file:/var/lib/padel/padel.db')).toBe('/var/lib/padel/padel.db');
    expect(localDbPath('file:///var/lib/padel/padel.db')).toBe('/var/lib/padel/padel.db');
    expect(localDbPath('file://localhost/var/lib/padel.db')).toBe('/var/lib/padel.db');
  });

  it('ignores the query and fragment and decodes percent-encoding', () => {
    expect(localDbPath('file:./data/padel.db?mode=rwc#x')).toBe('./data/padel.db');
    expect(localDbPath('file:./my%20data/padel.db')).toBe('./my data/padel.db');
    expect(localDbPath('FILE:./data/padel.db')).toBe('./data/padel.db');
  });

  it('keeps the raw path when percent-encoding is malformed', () => {
    expect(localDbPath('file:./data/100%.db')).toBe('./data/100%.db');
  });

  it('returns null for remote URLs', () => {
    expect(localDbPath('libsql://padel-example.turso.io')).toBeNull();
    expect(localDbPath('https://padel-example.turso.io')).toBeNull();
    expect(localDbPath('http://127.0.0.1:8080')).toBeNull();
    expect(localDbPath('wss://padel-example.turso.io')).toBeNull();
  });

  it('returns null for in-memory and empty databases', () => {
    expect(localDbPath(':memory:')).toBeNull();
    expect(localDbPath('file::memory:')).toBeNull();
    expect(localDbPath('file:shared?mode=memory&cache=shared')).toBeNull();
    expect(localDbPath('file:')).toBeNull();
    expect(localDbPath('file://')).toBeNull();
  });
});

describe('ensureLocalDbDir', () => {
  it('creates nested parent folders for an absolute file: URL', () => {
    const root = mkdtempSync(join(tmpdir(), 'padel-dbdir-'));
    const dir = join(root, 'a', 'b', 'c');
    expect(existsSync(dir)).toBe(false);
    expect(ensureLocalDbDir(`file:${join(dir, 'padel.db')}`)).toBe(dir);
    expect(existsSync(dir)).toBe(true);
    // Running again on an existing folder is fine.
    expect(ensureLocalDbDir(`file://${join(dir, 'padel.db')}`)).toBe(dir);
  });

  it('creates a relative file: URL folder under the working directory', () => {
    const root = mkdtempSync(join(tmpdir(), 'padel-dbdir-'));
    const previous = process.cwd();
    process.chdir(root);
    try {
      expect(ensureLocalDbDir('file:./data/nested/padel.db')).toBe('./data/nested');
      expect(existsSync(join(root, 'data', 'nested'))).toBe(true);
    } finally {
      process.chdir(previous);
    }
  });

  it('does nothing for remote and in-memory URLs', () => {
    expect(ensureLocalDbDir('libsql://padel-example.turso.io')).toBeNull();
    expect(ensureLocalDbDir('https://padel-example.turso.io')).toBeNull();
    expect(ensureLocalDbDir(':memory:')).toBeNull();
  });
});

describe('getDb on a missing data folder', () => {
  const original = process.env.TURSO_DATABASE_URL;
  afterEach(() => {
    process.env.TURSO_DATABASE_URL = original;
    vi.resetModules();
  });

  it('creates the folder and the database file on first use', async () => {
    const root = mkdtempSync(join(tmpdir(), 'padel-dbdir-'));
    const file = join(root, 'missing', 'nested', 'padel.db');
    process.env.TURSO_DATABASE_URL = `file:${file}`;
    vi.resetModules();
    const { getDb } = await import('../../lib/db');
    const db = await getDb();
    const res = await db.execute('SELECT COUNT(*) AS n FROM users');
    expect(Number(res.rows[0].n)).toBe(0);
    expect(existsSync(resolve(file))).toBe(true);
  });
});
