import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { config, middleware } from '../middleware';

const SELF = 'http://localhost:3000';
const ALLOWED = 'https://flutter.example';
const DISALLOWED = 'https://evil.example';

function request(method: string, origin?: string): NextRequest {
  const headers = new Headers({ host: 'localhost:3000' });
  if (origin) headers.set('origin', origin);
  if (method === 'OPTIONS') headers.set('access-control-request-method', 'POST');
  return new NextRequest(`${SELF}/api/matches`, { method, headers });
}

describe('middleware CORS', () => {
  const previous = process.env.ALLOWED_ORIGINS;

  beforeEach(() => {
    process.env.ALLOWED_ORIGINS = `${ALLOWED}, https://other.example`;
  });

  afterEach(() => {
    if (previous === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = previous;
  });

  it('only runs on /api/*', () => {
    expect(config.matcher).toBe('/api/:path*');
  });

  it('echoes an allowed origin and sets Vary: Origin', () => {
    const res = middleware(request('GET', ALLOWED));
    expect(res.headers.get('x-middleware-next')).toBe('1');
    expect(res.headers.get('access-control-allow-origin')).toBe(ALLOWED);
    expect(res.headers.get('access-control-allow-methods')).toContain('POST');
    expect(res.headers.get('access-control-allow-headers')).toContain('Authorization');
    expect(res.headers.get('vary')).toBe('Origin');
  });

  it('sends no CORS headers to a disallowed origin', () => {
    const res = middleware(request('GET', DISALLOWED));
    expect(res.headers.get('x-middleware-next')).toBe('1');
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    expect(res.headers.get('access-control-allow-methods')).toBeNull();
    expect(res.headers.get('vary')).toBe('Origin');
  });

  it('never sends a wildcard origin', () => {
    for (const origin of [ALLOWED, DISALLOWED, undefined]) {
      expect(middleware(request('GET', origin)).headers.get('access-control-allow-origin')).not.toBe('*');
    }
  });

  it('passes requests without an Origin through without CORS headers', () => {
    const res = middleware(request('GET'));
    expect(res.headers.get('x-middleware-next')).toBe('1');
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    expect(res.headers.get('vary')).toBe('Origin');
  });

  it('allows the same origin (Flutter client at /app) even when ALLOWED_ORIGINS is unset', () => {
    delete process.env.ALLOWED_ORIGINS;
    const res = middleware(request('POST', SELF));
    expect(res.headers.get('access-control-allow-origin')).toBe(SELF);
    expect(middleware(request('GET', ALLOWED)).headers.get('access-control-allow-origin')).toBeNull();
  });

  it('rejects a downgraded scheme on the same host', () => {
    delete process.env.ALLOWED_ORIGINS;
    const req = new NextRequest('https://padel.example/api/matches', {
      headers: { host: 'padel.example', origin: 'http://padel.example' },
    });
    expect(middleware(req).headers.get('access-control-allow-origin')).toBeNull();
  });

  it('answers an allowed preflight with 204 and CORS headers', async () => {
    const res = middleware(request('OPTIONS', ALLOWED));
    expect(res.status).toBe(204);
    expect(res.headers.get('x-middleware-next')).toBeNull();
    expect(res.headers.get('access-control-allow-origin')).toBe(ALLOWED);
    expect(res.headers.get('access-control-allow-methods')).toContain('DELETE');
    expect(res.headers.get('access-control-allow-headers')).toContain('Content-Type');
    expect(res.headers.get('vary')).toBe('Origin');
    expect(await res.text()).toBe('');
  });

  it('answers a disallowed preflight without CORS headers', () => {
    const res = middleware(request('OPTIONS', DISALLOWED));
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    expect(res.headers.get('access-control-allow-methods')).toBeNull();
    expect(res.headers.get('access-control-allow-headers')).toBeNull();
    expect(res.headers.get('vary')).toBe('Origin');
  });
});
