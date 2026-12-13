import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from '@/app/api/me/route';
import { signToken } from '@/lib/auth';

const user = { userId: 7, username: 'Alex', email: 'alex@test.com' };
const TEST_SECRET = 'test-secret-0123456789abcdef0123456789';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function req(headers: Record<string, string> = {}): NextRequest {
  return new NextRequest('http://test/api/me', { headers });
}

function bearer(token: string): NextRequest {
  return req({ authorization: `Bearer ${token}` });
}

describe('GET /api/me', () => {
  it('returns user null without a session', async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ user: null });
  });

  it('returns the user for a valid bearer token', async () => {
    vi.stubEnv('JWT_SECRET', TEST_SECRET);
    const res = await GET(bearer(await signToken(user)));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ user });
  });

  it('returns the user for a valid auth_token cookie', async () => {
    vi.stubEnv('JWT_SECRET', TEST_SECRET);
    const res = await GET(req({ cookie: `auth_token=${await signToken(user)}` }));
    expect(await res.json()).toEqual({ user });
  });

  it('ignores an authorization header that is not a bearer token', async () => {
    const res = await GET(req({ authorization: 'Basic abc' }));
    expect(await res.json()).toEqual({ user: null });
  });

  it('returns user null for an invalid token', async () => {
    vi.stubEnv('JWT_SECRET', TEST_SECRET);
    const res = await GET(bearer('not-a-token'));
    expect(await res.json()).toEqual({ user: null });
  });

  it('returns a 500 JSON error when the production secret is missing', async () => {
    vi.stubEnv('JWT_SECRET', TEST_SECRET);
    const token = await signToken(user);
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('JWT_SECRET', undefined);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await GET(bearer(token));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal server error' });
  });
});
