import type { NextRequest } from 'next/server';

/**
 * The caller's IP as reported by the hosting proxy: the first entry of
 * X-Forwarded-For, else X-Real-IP, else "unknown". Only as trustworthy as
 * the proxy in front of the app (hosting platforms overwrite these headers;
 * a bare `next start` passes on whatever the client sent), so use it for
 * rate limiting, not for access decisions.
 */
export function clientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || req.headers.get('x-real-ip')?.trim() || 'unknown';
}
