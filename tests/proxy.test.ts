import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { NextRequest } from 'next/server';
import { config, proxy } from '../proxy';

const SELF = 'http://localhost:3000';
const ALLOWED = 'https://flutter.example';
const DISALLOWED = 'https://evil.example';

function request(method: string, origin?: string): NextRequest {
  const headers = new Headers({ host: 'localhost:3000' });
  if (origin) headers.set('origin', origin);
  if (method === 'OPTIONS') headers.set('access-control-request-method', 'POST');
  return new NextRequest(`${SELF}/api/matches`, { method, headers });
}

describe('proxy CORS', () => {
  const previous = process.env.ALLOWED_ORIGINS;

  beforeEach(() => {
    process.env.ALLOWED_ORIGINS = `${ALLOWED}, https://other.example`;
  });

  afterEach(() => {
    if (previous === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = previous;
  });

  it('uses the Next.js 16 proxy file convention, not the deprecated middleware one', () => {
    const root = join(__dirname, '..');
    expect(existsSync(join(root, 'proxy.ts'))).toBe(true);
    expect(existsSync(join(root, 'middleware.ts'))).toBe(false);
  });

  it('only runs on /api/*', () => {
    expect(config.matcher).toBe('/api/:path*');
  });

  it('echoes an allowed origin and sets Vary: Origin', () => {
    const res = proxy(request('GET', ALLOWED));
    expect(res.headers.get('x-middleware-next')).toBe('1');
    expect(res.headers.get('access-control-allow-origin')).toBe(ALLOWED);
    expect(res.headers.get('access-control-allow-methods')).toContain('POST');
    expect(res.headers.get('access-control-allow-headers')).toContain('Authorization');
    expect(res.headers.get('vary')).toBe('Origin');
  });

  it('sends no CORS headers to a disallowed origin', () => {
    const res = proxy(request('GET', DISALLOWED));
    expect(res.headers.get('x-middleware-next')).toBe('1');
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    expect(res.headers.get('access-control-allow-methods')).toBeNull();
    expect(res.headers.get('vary')).toBe('Origin');
  });

  it('never sends a wildcard origin', () => {
    for (const origin of [ALLOWED, DISALLOWED, undefined]) {
      expect(proxy(request('GET', origin)).headers.get('access-control-allow-origin')).not.toBe('*');
    }
  });

  it('passes requests without an Origin through without CORS headers', () => {
    const res = proxy(request('GET'));
    expect(res.headers.get('x-middleware-next')).toBe('1');
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    expect(res.headers.get('vary')).toBe('Origin');
  });

  it('allows the same origin (Flutter client at /app) even when ALLOWED_ORIGINS is unset', () => {
    delete process.env.ALLOWED_ORIGINS;
    const res = proxy(request('POST', SELF));
    expect(res.headers.get('access-control-allow-origin')).toBe(SELF);
    expect(proxy(request('GET', ALLOWED)).headers.get('access-control-allow-origin')).toBeNull();
  });

  it('rejects a downgraded scheme on the same host', () => {
    delete process.env.ALLOWED_ORIGINS;
    const req = new NextRequest('https://padel.example/api/matches', {
      headers: { host: 'padel.example', origin: 'http://padel.example' },
    });
    expect(proxy(req).headers.get('access-control-allow-origin')).toBeNull();
  });

  it('answers an allowed preflight with 204 and CORS headers', async () => {
    const res = proxy(request('OPTIONS', ALLOWED));
    expect(res.status).toBe(204);
    expect(res.headers.get('x-middleware-next')).toBeNull();
    expect(res.headers.get('access-control-allow-origin')).toBe(ALLOWED);
    expect(res.headers.get('access-control-allow-methods')).toContain('DELETE');
    expect(res.headers.get('access-control-allow-headers')).toContain('Content-Type');
    expect(res.headers.get('vary')).toBe('Origin');
    expect(await res.text()).toBe('');
  });

  it('allows the Idempotency-Key header in an allowed preflight', () => {
    const res = proxy(request('OPTIONS', ALLOWED));
    const allowed = (res.headers.get('access-control-allow-headers') ?? '')
      .split(',')
      .map((h) => h.trim().toLowerCase());
    expect(allowed).toEqual(expect.arrayContaining(['content-type', 'authorization', 'idempotency-key']));
  });

  it('answers a disallowed preflight without CORS headers', () => {
    const res = proxy(request('OPTIONS', DISALLOWED));
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    expect(res.headers.get('access-control-allow-methods')).toBeNull();
    expect(res.headers.get('access-control-allow-headers')).toBeNull();
    expect(res.headers.get('vary')).toBe('Origin');
  });
});
