import { mkdirSync } from 'fs';
import { dirname } from 'path';

// libSQL opens local `file:` databases but does not create their parent
// folder, so a fresh clone fails until `data/` exists. These helpers find the
// local path in a database URL and create its folder before the client opens.

/** Database used when `TURSO_DATABASE_URL` is not set. */
export const DEFAULT_DATABASE_URL = 'file:./data/padel.db';

/**
 * Returns the filesystem path of a local `file:` database URL, or null for
 * remote URLs (`libsql:`, `https:`, ...) and in-memory databases.
 * Follows libSQL's parsing: `file:relative/x.db`, `file:/abs/x.db` and
 * `file:///abs/x.db` (empty or `localhost` host); query and fragment ignored.
 */
export function localDbPath(url: string): string | null {
  if (!/^file:/i.test(url)) return null;
  let rest = url.slice('file:'.length);
  const queryStart = rest.search(/[?#]/);
  const query = queryStart === -1 ? '' : rest.slice(queryStart);
  if (queryStart !== -1) rest = rest.slice(0, queryStart);
  if (/[?&]mode=memory(&|#|$)/.test(query)) return null;
  if (rest.startsWith('//')) {
    const slash = rest.indexOf('/', 2);
    rest = slash === -1 ? '' : rest.slice(slash);
  }
  let path = rest;
  try {
    path = decodeURIComponent(rest);
  } catch {
    // Malformed percent-encoding: keep the raw text; libSQL reports the error.
  }
  if (path === '' || path === ':memory:') return null;
  return path;
}

/**
 * Creates the parent folder of a local `file:` database (recursively) so
 * libSQL can create the database file. Does nothing for remote or in-memory
 * URLs. Returns the folder it ensured, or null when there was nothing to do.
 */
export function ensureLocalDbDir(url: string): string | null {
  const path = localDbPath(url);
  if (!path) return null;
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true });
  return dir;
}
