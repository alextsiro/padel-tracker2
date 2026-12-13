import { loadEnvConfig } from '@next/env';
import { DEFAULT_DATABASE_URL } from './db-path';

// Environment handling for `npm run db:migrate` (scripts/migrate-db.mts).
// The script runs outside Next.js, so it loads the env files itself; otherwise
// it would silently migrate the default local database instead of the one the
// app is configured to use.

type Env = Record<string, string | undefined>;
type Log = { info: (...args: unknown[]) => void; error: (...args: unknown[]) => void };

export interface MigrateTarget {
  /** The database URL the migration will use. */
  url: string;
  /** `url` with credentials, query and fragment removed; safe to print. */
  displayUrl: string;
  /** Whether `TURSO_AUTH_TOKEN` is set (its value is never returned). */
  hasAuthToken: boolean;
}

/**
 * Returns a database URL that is safe to print: drops `user:password@` and the
 * query and fragment (libSQL accepts `?authToken=...` in the URL).
 */
export function redactDbUrl(url: string): string {
  const noQuery = url.replace(/[?#][\s\S]*$/, '');
  return noQuery.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/]*@/i, '$1');
}

/** Resolves the migration target from an environment, as `lib/db.ts` does. */
export function resolveMigrateTarget(env: Env): MigrateTarget {
  const url = env.TURSO_DATABASE_URL ?? DEFAULT_DATABASE_URL;
  return { url, displayUrl: redactDbUrl(url), hasAuthToken: Boolean(env.TURSO_AUTH_TOKEN) };
}

/**
 * Loads `.env*` files from `dir` into `process.env` the way Next.js does
 * (`.env.development.local`, `.env.local`, `.env.development`, `.env`; the
 * `.env.production*` files instead when `NODE_ENV=production`). Variables
 * already set in the shell win. Returns the resulting migration target.
 */
export function loadMigrateEnv(dir: string, log?: Log): MigrateTarget {
  const dev = process.env.NODE_ENV !== 'production';
  loadEnvConfig(dir, dev, log, true);
  return resolveMigrateTarget(process.env);
}
