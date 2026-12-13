import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { clientIp } from '@/lib/client-ip';

const req = (headers: Record<string, string>) => new NextRequest('http://test/api/device/code', { headers });

describe('clientIp', () => {
  it('takes the first X-Forwarded-For entry', () => {
    expect(clientIp(req({ 'x-forwarded-for': ' 203.0.113.7 , 10.0.0.1' }))).toBe('203.0.113.7');
  });

  it('falls back to X-Real-IP, then to "unknown"', () => {
    expect(clientIp(req({ 'x-real-ip': '198.51.100.2' }))).toBe('198.51.100.2');
    expect(clientIp(req({ 'x-forwarded-for': '' }))).toBe('unknown');
    expect(clientIp(req({}))).toBe('unknown');
  });
});
