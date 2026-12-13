import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { resetEnv } from '@next/env';
import { loadMigrateEnv, redactDbUrl, resolveMigrateTarget } from '../../lib/migrate-env';
import { DEFAULT_DATABASE_URL } from '../../lib/db-path';

const ROOT = resolve(__dirname, '../..');
const SCRIPT = join(ROOT, 'scripts/migrate-db.mts');
const TSX = join(ROOT, 'node_modules/.bin/tsx');
const tempDirs: string[] = [];

function tempDir(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'padel-migrate-env-'));
  tempDirs.push(dir);
  for (const [name, contents] of Object.entries(files)) writeFileSync(join(dir, name), contents);
  return dir;
}

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

describe('redactDbUrl', () => {
  it('keeps local file URLs unchanged', () => {
    expect(redactDbUrl('file:./tmp/x.db')).toBe('file:./tmp/x.db');
    expect(redactDbUrl('file:///var/lib/padel.db')).toBe('file:///var/lib/padel.db');
  });

  it('keeps a remote URL without credentials unchanged', () => {
    expect(redactDbUrl('libsql://padel-example.turso.io')).toBe('libsql://padel-example.turso.io');
  });

  it('drops an authToken in the query', () => {
    const out = redactDbUrl('libsql://x.turso.io?authToken=secret123&tls=1');
    expect(out).toBe('libsql://x.turso.io');
    expect(out).not.toContain('secret123');
  });

  it('drops user info and the fragment', () => {
    const out = redactDbUrl('https://user:secret123@x.turso.io/db#secret123');
    expect(out).toBe('https://x.turso.io/db');
    expect(out).not.toContain('secret123');
  });
});

describe('resolveMigrateTarget', () => {
  it('uses the app default when TURSO_DATABASE_URL is unset', () => {
    expect(resolveMigrateTarget({})).toEqual({
      url: DEFAULT_DATABASE_URL,
      displayUrl: DEFAULT_DATABASE_URL,
      hasAuthToken: false,
    });
  });

  it('reports a token without returning its value', () => {
    const target = resolveMigrateTarget({
      TURSO_DATABASE_URL: 'libsql://x.turso.io?authToken=abc',
      TURSO_AUTH_TOKEN: 'tok',
    });
    expect(target).toEqual({
      url: 'libsql://x.turso.io?authToken=abc',
      displayUrl: 'libsql://x.turso.io',
      hasAuthToken: true,
    });
    expect(JSON.stringify(target)).not.toContain('tok"');
  });
});

describe('loadMigrateEnv', () => {
  const saved = {
    NODE_ENV: process.env.NODE_ENV,
    TURSO_DATABASE_URL: process.env.TURSO_DATABASE_URL,
    TURSO_AUTH_TOKEN: process.env.TURSO_AUTH_TOKEN,
  };
  const log = { info: vi.fn(), error: vi.fn() };

  beforeAll(() => {
    // Under Vitest NODE_ENV is "test", in which Next.js skips .env.local.
    (process.env as Record<string, string | undefined>).NODE_ENV = 'development';
    delete process.env.TURSO_DATABASE_URL;
    delete process.env.TURSO_AUTH_TOKEN;
  });

  afterAll(() => {
    resetEnv();
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('reads TURSO_DATABASE_URL from .env.local before .env', () => {
    const dir = tempDir({
      '.env.local': 'TURSO_DATABASE_URL=file:./tmp/local.db\nTURSO_AUTH_TOKEN=tok\n',
      '.env': 'TURSO_DATABASE_URL=file:./tmp/base.db\n',
    });
    expect(loadMigrateEnv(dir, log)).toEqual({
      url: 'file:./tmp/local.db',
      displayUrl: 'file:./tmp/local.db',
      hasAuthToken: true,
    });
    expect(process.env.TURSO_DATABASE_URL).toBe('file:./tmp/local.db');
  });

  it('reads .env when there is no .env.local', () => {
    const dir = tempDir({ '.env': 'TURSO_DATABASE_URL=file:./tmp/base.db\n' });
    expect(loadMigrateEnv(dir, log).url).toBe('file:./tmp/base.db');
  });

  it('falls back to the default database without env files', () => {
    const dir = tempDir();
    expect(loadMigrateEnv(dir, log)).toEqual(resolveMigrateTarget({}));
    expect(process.env.TURSO_AUTH_TOKEN).toBeUndefined();
  });
});

describe('npm run db:migrate (scripts/migrate-db.mts)', () => {
  function runScript(cwd: string, extraEnv: Record<string, string> = {}): string {
    const env: Record<string, string | undefined> = { ...process.env, ...extraEnv };
    for (const key of ['NODE_ENV', 'TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN', '__NEXT_PROCESSED_ENV']) {
      if (!(key in extraEnv)) delete env[key];
    }
    return execFileSync(TSX, [SCRIPT], {
      cwd,
      // NODE_ENV is removed on purpose: Next.js skips .env.local when it is "test".
      env: env as NodeJS.ProcessEnv,
      encoding: 'utf8',
    });
  }

  it('migrates the database named in .env.local', () => {
    const dir = tempDir({
      '.env.local': 'TURSO_DATABASE_URL=file:./tmp/x.db\nTURSO_AUTH_TOKEN=secret123\n',
    });
    const out = runScript(dir);
    expect(out).toContain('Migrating file:./tmp/x.db (with TURSO_AUTH_TOKEN)');
    expect(out).toMatch(/^1 {2}initial schema/m);
    expect(out).not.toContain('secret123');
    expect(existsSync(join(dir, 'tmp/x.db'))).toBe(true);
    expect(existsSync(join(dir, 'data'))).toBe(false);
  }, 30_000);

  it('lets a variable exported in the shell win over .env.local', () => {
    const dir = tempDir({ '.env.local': 'TURSO_DATABASE_URL=file:./tmp/x.db\n' });
    const out = runScript(dir, { TURSO_DATABASE_URL: 'file:./tmp/exported.db' });
    expect(out).toContain('Migrating file:./tmp/exported.db\n');
    expect(existsSync(join(dir, 'tmp/exported.db'))).toBe(true);
    expect(existsSync(join(dir, 'tmp/x.db'))).toBe(false);
  }, 30_000);
});
