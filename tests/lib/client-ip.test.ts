import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { clientIp, normalizeIp, rateLimitKey, trustedProxyHops } from '@/lib/client-ip';

const req = (headers: Record<string, string>) => new NextRequest('http://test/api/device/code', { headers });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('trustedProxyHops', () => {
  it('defaults to one hop when TRUSTED_PROXY_HOPS is unset or empty', () => {
    vi.stubEnv('TRUSTED_PROXY_HOPS', undefined);
    expect(trustedProxyHops()).toBe(1);
    vi.stubEnv('TRUSTED_PROXY_HOPS', ' ');
    expect(trustedProxyHops()).toBe(1);
  });

  it('reads a whole number, 0 included', () => {
    vi.stubEnv('TRUSTED_PROXY_HOPS', '2');
    expect(trustedProxyHops()).toBe(2);
    vi.stubEnv('TRUSTED_PROXY_HOPS', '0');
    expect(trustedProxyHops()).toBe(0);
  });

  it('falls back to one hop with a single warning for an invalid value', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const value of ['-1', 'two', '1.5']) {
      vi.stubEnv('TRUSTED_PROXY_HOPS', value);
      expect(trustedProxyHops()).toBe(1);
    }
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('TRUSTED_PROXY_HOPS');
  });
});

describe('normalizeIp', () => {
  it('keeps plain IPv4 and IPv6 addresses', () => {
    expect(normalizeIp(' 203.0.113.7 ')).toBe('203.0.113.7');
    expect(normalizeIp('2001:DB8::1')).toBe('2001:db8::1');
  });

  it('drops ports and unwraps IPv4-mapped IPv6', () => {
    expect(normalizeIp('203.0.113.7:51234')).toBe('203.0.113.7');
    expect(normalizeIp('[2001:db8::1]:443')).toBe('2001:db8::1');
    expect(normalizeIp('[2001:db8::1]')).toBe('2001:db8::1');
    expect(normalizeIp('::ffff:198.51.100.2')).toBe('198.51.100.2');
  });

  it('writes every spelling of an IPv6 address the same way (RFC 5952)', () => {
    for (const spelling of ['2001:db8::1', '2001:DB8:0:0:0:0:0:1', '2001:0db8::0001', '2001:db8:0::0:1']) {
      expect(normalizeIp(spelling)).toBe('2001:db8::1');
    }
    expect(normalizeIp('::')).toBe('::');
    expect(normalizeIp('0:0:0:0:0:0:0:1')).toBe('::1');
    expect(normalizeIp('2001:db8:0:0:1:0:0:1')).toBe('2001:db8::1:0:0:1');
    expect(normalizeIp('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2:3:4:5:6');
    expect(normalizeIp('2001:db8:0:1:2:3:4:0')).toBe('2001:db8:0:1:2:3:4:0');
    expect(normalizeIp('1::')).toBe('1::');
    expect(normalizeIp('64:ff9b::192.0.2.33')).toBe('64:ff9b::c000:221');
  });

  it('drops IPv6 zone ids', () => {
    expect(normalizeIp('fe80::1%eth0')).toBe('fe80::1');
    expect(normalizeIp('[fe80::1%25en0]:8080')).toBe('fe80::1');
  });

  it('unwraps IPv4-mapped IPv6 in every spelling', () => {
    expect(normalizeIp('::FFFF:198.51.100.2')).toBe('198.51.100.2');
    expect(normalizeIp('::ffff:c633:6402')).toBe('198.51.100.2');
    expect(normalizeIp('0:0:0:0:0:ffff:198.51.100.2')).toBe('198.51.100.2');
    expect(normalizeIp('[::ffff:198.51.100.2]:443')).toBe('198.51.100.2');
  });

  it('refuses anything that is not an IP address', () => {
    for (const entry of ['unknown', '', 'example.com', '999.1.1.1', '[nope]:80', '%eth0', '1.2.3.4%eth0']) {
      expect(normalizeIp(entry)).toBeNull();
    }
  });
});

describe('clientIp', () => {
  it('ignores a spoofed left-most X-Forwarded-For entry with one trusted hop', () => {
    // The proxy appended the real peer (203.0.113.7) to what the client sent.
    const honest = req({ 'x-forwarded-for': '203.0.113.7' });
    const spoofed = req({ 'x-forwarded-for': '1.2.3.4, 5.6.7.8, 203.0.113.7' });
    expect(clientIp(honest, 1)).toBe('203.0.113.7');
    expect(clientIp(spoofed, 1)).toBe('203.0.113.7');
  });

  it('uses TRUSTED_PROXY_HOPS by default', () => {
    const r = req({ 'x-forwarded-for': '1.2.3.4, 203.0.113.7, 10.0.0.1' });
    vi.stubEnv('TRUSTED_PROXY_HOPS', undefined);
    expect(clientIp(r)).toBe('10.0.0.1');
    vi.stubEnv('TRUSTED_PROXY_HOPS', '2');
    expect(clientIp(r)).toBe('203.0.113.7');
  });

  it('takes the entry `hops` places from the right, or the left-most when there are fewer', () => {
    const r = req({ 'x-forwarded-for': ' 198.51.100.9 , ,203.0.113.7 , 10.0.0.1' });
    expect(clientIp(r, 2)).toBe('203.0.113.7');
    expect(clientIp(r, 3)).toBe('198.51.100.9');
    expect(clientIp(r, 9)).toBe('198.51.100.9');
  });

  it('trusts no header with zero hops', () => {
    expect(clientIp(req({ 'x-forwarded-for': '203.0.113.7', 'x-real-ip': '198.51.100.2' }), 0)).toBeNull();
  });

  it('falls back to X-Real-IP, then to null', () => {
    expect(clientIp(req({ 'x-real-ip': '198.51.100.2' }), 1)).toBe('198.51.100.2');
    expect(clientIp(req({ 'x-forwarded-for': ' , ', 'x-real-ip': '198.51.100.2' }), 1)).toBe('198.51.100.2');
    expect(clientIp(req({ 'x-forwarded-for': '' }), 1)).toBeNull();
    expect(clientIp(req({}), 1)).toBeNull();
  });

  it('returns null when the chosen entry is not an IP address', () => {
    expect(clientIp(req({ 'x-forwarded-for': '203.0.113.7, unknown' }), 1)).toBeNull();
    expect(clientIp(req({ 'x-real-ip': 'garbage' }), 1)).toBeNull();
  });
});

describe('rateLimitKey', () => {
  it('gives two IPv6 addresses in the same /64 the same key', () => {
    const a = rateLimitKey('2001:db8:aa:1::1');
    expect(a).toBe('2001:db8:aa:1::/64');
    expect(rateLimitKey('2001:db8:aa:1:ffff:ffff:ffff:ffff')).toBe(a);
    expect(rateLimitKey('2001:0DB8:00aa:0001:1234:5678:9abc:def0')).toBe(a);
    expect(rateLimitKey('[2001:db8:aa:1::42]:443')).toBe(a);
  });

  it('gives IPv6 addresses in different /64s different keys', () => {
    const a = rateLimitKey('2001:db8:aa:1::1');
    expect(rateLimitKey('2001:db8:aa:2::1')).not.toBe(a);
    expect(rateLimitKey('2001:db8:ab:1::1')).not.toBe(a);
    expect(rateLimitKey('2001:db9:aa:1::1')).not.toBe(a);
  });

  it('handles compressed forms and zone ids', () => {
    expect(rateLimitKey('::')).toBe('::/64');
    expect(rateLimitKey('::1')).toBe('::/64');
    expect(rateLimitKey('2001:db8::1')).toBe('2001:db8::/64');
    expect(rateLimitKey('2001:db8::1:0:0:1')).toBe('2001:db8::/64');
    expect(rateLimitKey('fe80::1%eth0')).toBe(rateLimitKey('fe80::2%eth1'));
    expect(rateLimitKey('fe80::1%eth0')).toBe('fe80::/64');
  });

  it('keeps IPv4 and IPv4-mapped addresses whole', () => {
    expect(rateLimitKey('203.0.113.7')).toBe('203.0.113.7');
    expect(rateLimitKey('203.0.113.8')).toBe('203.0.113.8');
    expect(rateLimitKey('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(rateLimitKey('::ffff:cb00:7108')).toBe('203.0.113.8');
  });

  it('returns a string that is not an IP address unchanged', () => {
    expect(rateLimitKey('unknown')).toBe('unknown');
  });
});
