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
 * The eight 16-bit groups of a valid IPv6 address (no zone id), with `::`
 * expanded and a dotted IPv4 tail split into two groups, or null when the
 * text does not make eight groups (callers check with isIP first; the guard
 * keeps a malformed header from throwing if that check ever moves).
 */
export function ipv6Groups(ip: string): number[] | null {
  const toGroups = (part: string): number[] => {
    if (!part) return [];
    return part.split(':').flatMap((g) => {
      if (!g.includes('.')) return [parseInt(g, 16)];
      const [a, b, c, d] = g.split('.').map(Number);
      return [(a << 8) | b, (c << 8) | d];
    });
  };
  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const head = toGroups(halves[0]);
  if (halves.length === 1) return head.length === 8 ? head : null;
  const tail = toGroups(halves[1]);
  const fill = 8 - head.length - tail.length;
  if (fill < 0) return null;
  return [...head, ...new Array<number>(fill).fill(0), ...tail];
}

/** Dotted IPv4 text for the last two of eight IPv6 groups. */
function ipv4Tail(groups: number[]): string {
  return [groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff].join('.');
}

/**
 * The IPv4 address embedded in an IPv6 address that stands for an IPv4
 * client, or null for any other IPv6 address:
 * - `64:ff9b::/96`, NAT64 (RFC 6052): an IPv6-only network's gateway
 *   translating IPv4 clients;
 * - `::ffff:0:0:0/96`, IPv4-translated (RFC 7915, `::ffff:0:a.b.c.d`);
 * - `::/96`, deprecated IPv4-compatible (RFC 4291, `::a.b.c.d`), only when
 *   the IPv4 address is outside 0.0.0.0/8. That keeps the unspecified
 *   address `::` and the loopback `::1` (which would read as 0.0.0.0 and
 *   0.0.0.1, neither a real client) as IPv6.
 * IPv4-mapped `::ffff:a.b.c.d` is unwrapped earlier, by normalizeIp.
 */
function embeddedIpv4(groups: number[]): string | null {
  const [g0, g1, g2, g3, g4, g5, g6] = groups;
  const zero4 = g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0;
  if (g0 === 0x64 && g1 === 0xff9b && zero4) return ipv4Tail(groups);
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0) {
    if (g4 === 0xffff && g5 === 0) return ipv4Tail(groups);
    if (g4 === 0 && g5 === 0 && g6 >> 8 !== 0) return ipv4Tail(groups);
  }
  return null;
}

/**
 * RFC 5952 text for eight IPv6 groups: lower-case hex without leading zeros,
 * the longest run of two or more zero groups (the first one on a tie)
 * written as `::`.
 */
function formatIpv6(groups: number[]): string {
  let bestStart = -1;
  let bestLen = 1;
  for (let i = 0; i < 8; ) {
    if (groups[i] !== 0) {
      i++;
      continue;
    }
    let j = i;
    while (j < 8 && groups[j] === 0) j++;
    if (j - i > bestLen) {
      bestStart = i;
      bestLen = j - i;
    }
    i = j;
  }
  const hex = (gs: number[]) => gs.map((g) => g.toString(16)).join(':');
  if (bestStart < 0) return hex(groups);
  return `${hex(groups.slice(0, bestStart))}::${hex(groups.slice(bestStart + bestLen))}`;
}

/**
 * The address in a proxy header entry, without a port or IPv6 zone id, in
 * one canonical spelling, or null when the entry is not an IP address.
 * IPv4-mapped IPv6 (`::ffff:198.51.100.2`, also in hex) becomes IPv4; other
 * IPv6 is written in RFC 5952 form, so every spelling of one address
 * (`2001:DB8:0:0::1`, `2001:db8::0001`) gives the same string.
 */
export function normalizeIp(entry: string): string | null {
  let ip = entry.trim();
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(ip);
  if (bracketed) ip = bracketed[1];
  else if (/^[\d.]+:\d+$/.test(ip)) ip = ip.slice(0, ip.lastIndexOf(':'));
  ip = ip.toLowerCase();
  // A zone id (fe80::1%eth0, or %25eth0 inside a URL) names a local
  // interface, not part of the address.
  if (ip.includes(':') && ip.includes('%')) ip = ip.slice(0, ip.indexOf('%'));
  const version = isIP(ip);
  if (version === 4) return ip;
  if (version !== 6) return null;
  const groups = ipv6Groups(ip);
  if (groups === null) return null;
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) return ipv4Tail(groups);
  return formatIpv6(groups);
}

/**
 * The rate-limit key for a client address. IPv4 (and IPv4-mapped IPv6) is
 * keyed on the whole address, and so is an IPv6 address that embeds an
 * IPv4 client (NAT64 `64:ff9b::a.b.c.d`, `::ffff:0:a.b.c.d`, `::a.b.c.d`;
 * see embeddedIpv4): its key is the IPv4 address, the same as when that
 * client connects over IPv4, so all IPv4 users behind one NAT64 gateway do
 * not share one /64 key. Other IPv6 is keyed on its /64 prefix, written as
 * `2001:db8:0:1::/64`: an ISP or host hands one customer at least a /64,
 * and the customer can pick any of its 2^64 addresses, so a per-address
 * limit would not hold back a single client. Any spelling of an address is
 * accepted; a string that is not an IP address is returned unchanged.
 */
export function rateLimitKey(ip: string): string {
  const normal = normalizeIp(ip);
  if (normal === null) return ip;
  if (isIP(normal) === 4) return normal;
  const groups = ipv6Groups(normal);
  if (groups === null) return ip;
  return embeddedIpv4(groups) ?? `${formatIpv6([...groups.slice(0, 4), 0, 0, 0, 0])}/64`;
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
