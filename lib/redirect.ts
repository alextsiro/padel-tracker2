// Helpers for sending a visitor back to the page they asked for after they
// sign in (`/login?next=/players/3`). `next` comes from the address bar, so it
// is untrusted: only a path on this site is accepted, never another origin.

const MAX_NEXT_LENGTH = 2048;

const AUTH_PAGES = new Set(['/login', '/register']);

// Any base works: it only lets URL() resolve a relative path so the result's
// origin can be compared with it.
const BASE = 'http://localhost';

/**
 * Returns `value` as a same-origin relative path (pathname, query and hash),
 * or null when it is missing or could lead anywhere else.
 *
 * Rejected: non-strings, empty values, values that do not start with a single
 * `/` (absolute URLs, `javascript:`, relative paths), protocol-relative `//`,
 * any backslash (browsers treat `/\host` as `//host`), control characters and
 * whitespace (URL parsers drop tabs and newlines, so `/\t/host` would become
 * `//host`), values longer than 2048 characters, and the login and register
 * pages themselves (with any query or trailing slash).
 */
export function safeNextPath(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  if (value.length === 0 || value.length > MAX_NEXT_LENGTH) return null;
  if (value[0] !== '/' || value[1] === '/') return null;
  if (value.includes('\\')) return null;
  // Control characters, whitespace and line/paragraph separators.
  if (/[\u0000-\u0020\u007f-\u009f\u2028\u2029]/.test(value)) return null;

  let url: URL;
  try {
    url = new URL(value, BASE);
  } catch {
    return null;
  }
  if (url.origin !== BASE) return null;
  const path = `${url.pathname}${url.search}${url.hash}`;
  // Normalisation such as `/./` or `/..` must not turn the path into `//host`.
  if (!path.startsWith('/') || path.startsWith('//')) return null;
  // Sending a visitor who just signed in back to a sign-in form is no target.
  if (AUTH_PAGES.has(url.pathname.replace(/\/+$/, ''))) return null;
  return path;
}

/** Appends `?next=` to `path` when `next` is a safe path; otherwise returns `path` unchanged. */
export function withNext(path: string, next: unknown): string {
  const safe = safeNextPath(next);
  return safe === null ? path : `${path}?next=${encodeURIComponent(safe)}`;
}

/** The login URL that returns the visitor to `next` after signing in. */
export function loginUrl(next: unknown): string {
  return withNext('/login', next);
}
