import { isIP } from 'net';
import type { NextRequest } from 'next/server';

/** Proxies trusted when TRUSTED_PROXY_HOPS is unset (see trustedProxyHops). */
export const DEFAULT_TRUSTED_PROXY_HOPS = 1;

let warnedInvalidHops = false;

/**
 * How many reverse proxies in front of the app append the address they
 * received the request from to X-Forwarded-For: the TRUSTED_PROXY_HOPS
 * variable, a whole number >= 0. Unset or empty means 1, which suits one
 * appending proxy (nginx, Caddy, Fly.io, Render, Railway) and hosts that
 * replace the header with the client address alone (Vercel). 0 trusts no
 * proxy header at all. An invalid value falls back to 1 with a warning.
 */
export function trustedProxyHops(): number {
  const raw = process.env.TRUSTED_PROXY_HOPS?.trim();
  if (!raw) return DEFAULT_TRUSTED_PROXY_HOPS;
  if (/^\d+$/.test(raw)) return Number(raw);
  if (!warnedInvalidHops) {
    warnedInvalidHops = true;
    console.warn(
      `TRUSTED_PROXY_HOPS must be a whole number >= 0, got "${raw}"; using ${DEFAULT_TRUSTED_PROXY_HOPS}`
    );
  }
  return DEFAULT_TRUSTED_PROXY_HOPS;
}

/**
 * The address in a proxy header entry, without a port, in one canonical
 * spelling (IPv4-mapped IPv6 becomes IPv4, IPv6 is lower-cased), or null
 * when the entry is not an IP address.
 */
export function normalizeIp(entry: string): string | null {
  let ip = entry.trim();
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(ip);
  if (bracketed) ip = bracketed[1];
  else if (/^[\d.]+:\d+$/.test(ip)) ip = ip.slice(0, ip.lastIndexOf(':'));
  ip = ip.toLowerCase();
  if (ip.startsWith('::ffff:') && isIP(ip.slice(7)) === 4) ip = ip.slice(7);
  return isIP(ip) ? ip : null;
}

/**
 * The caller's IP for rate limiting, or null when it cannot be told.
 *
 * Each proxy appends the address it received the request from to
 * X-Forwarded-For, so only the right-most entries are written by proxies
 * the app trusts; anything to their left was sent by the client and can be
 * forged. With `hops` trusted proxies the client address is the entry
 * `hops` places from the right (the left-most one when there are fewer
 * entries). Without X-Forwarded-For, X-Real-IP is used. With hops = 0, or
 * when the chosen entry is not an IP address, the result is null.
 *
 * `next start` sets X-Forwarded-For to the socket address only when the
 * request has none, so without a proxy in front the header is whatever the
 * client sent. Use this for rate limiting, never for access decisions.
 */
export function clientIp(req: NextRequest, hops: number = trustedProxyHops()): string | null {
  if (hops <= 0) return null;
  const forwarded = req.headers.get('x-forwarded-for');
  const entries = (forwarded ?? '')
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean);
  if (entries.length > 0) return normalizeIp(entries[Math.max(0, entries.length - hops)]);
  const realIp = req.headers.get('x-real-ip');
  return realIp ? normalizeIp(realIp) : null;
}
