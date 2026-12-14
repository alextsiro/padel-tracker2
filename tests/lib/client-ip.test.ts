import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { clientIp, normalizeIp, trustedProxyHops } from '@/lib/client-ip';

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

  it('refuses anything that is not an IP address', () => {
    for (const entry of ['unknown', '', 'example.com', '999.1.1.1', '[nope]:80']) {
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
