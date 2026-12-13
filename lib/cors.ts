// CORS policy for /api/*. Pure functions so they can be unit tested without
// a running server; proxy.ts wires them to the request.

export const CORS_ALLOW_METHODS = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
// Idempotency-Key: optional retry key of POST /api/matches (#95, #113).
export const CORS_ALLOW_HEADERS = 'Content-Type, Authorization, Idempotency-Key';

/** Normalises an origin string (scheme://host[:port]); returns null when invalid. */
export function normalizeOrigin(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const origin = new URL(trimmed).origin;
    // Opaque origins (file:, data:, "null") cannot be allow-listed.
    return origin === 'null' ? null : origin;
  } catch {
    return null;
  }
}

/** Parses the comma-separated ALLOWED_ORIGINS value into normalised origins. */
export function parseAllowedOrigins(value: string | undefined): string[] {
  if (!value) return [];
  const origins = new Set<string>();
  for (const part of value.split(',')) {
    const origin = normalizeOrigin(part);
    if (origin) origins.add(origin);
  }
  return [...origins];
}

export interface CorsContext {
  /** Origins from ALLOWED_ORIGINS, already normalised. */
  allowedOrigins: string[];
  /** The origin the request was served on (e.g. req.nextUrl.origin). */
  selfOrigin?: string;
}

/**
 * Returns true when `origin` may make cross-origin calls to the API:
 * it is listed in ALLOWED_ORIGINS or exactly matches the app's own origin
 * (scheme, host and port). Host-only matching is deliberately not used: it
 * would let http:// or ws:// on the same host through for an https:// app.
 */
export function isOriginAllowed(origin: string | null | undefined, ctx: CorsContext): boolean {
  if (!origin) return false;
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  if (ctx.allowedOrigins.includes(normalized)) return true;
  if (ctx.selfOrigin && normalizeOrigin(ctx.selfOrigin) === normalized) return true;
  return false;
}

/**
 * Headers to add to a response for the given request origin. Always includes
 * `Vary: Origin` because the answer depends on the Origin header; the
 * Access-Control-* headers are only present for allowed origins.
 */
export function corsHeaders(origin: string | null | undefined, ctx: CorsContext): Record<string, string> {
  const headers: Record<string, string> = { Vary: 'Origin' };
  const normalized = origin ? normalizeOrigin(origin) : null;
  if (normalized && isOriginAllowed(normalized, ctx)) {
    headers['Access-Control-Allow-Origin'] = normalized;
    headers['Access-Control-Allow-Methods'] = CORS_ALLOW_METHODS;
    headers['Access-Control-Allow-Headers'] = CORS_ALLOW_HEADERS;
  }
  return headers;
}
