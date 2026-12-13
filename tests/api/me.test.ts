import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

// Vitest has no '@/' path alias configured; map the route's import to the
// real module so the handler runs against the actual lib/auth.
vi.mock('@/lib/auth', () => import('../../lib/auth'));

import { GET } from '../../app/api/me/route';
import { signToken } from '../../lib/auth';

const user = { userId: 7, username: 'Alex', email: 'alex@test.com' };
const TEST_SECRET = 'test-secret-0123456789abcdef0123456789';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function req(token?: string): NextRequest {
  return new NextRequest('http://test/api/me', {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
}

describe('GET /api/me', () => {
  it('returns user null without a token', async () => {
    const res = await GET(req());
    expect(await res.json()).toEqual({ user: null });
  });

  it('returns the user for a valid token', async () => {
    vi.stubEnv('JWT_SECRET', TEST_SECRET);
    const res = await GET(req(await signToken(user)));
    expect(await res.json()).toEqual({ user });
  });

  it('returns user null for an invalid token', async () => {
    vi.stubEnv('JWT_SECRET', TEST_SECRET);
    const res = await GET(req('not-a-token'));
    expect(await res.json()).toEqual({ user: null });
  });

  it('returns a 500 JSON error when the production secret is missing', async () => {
    vi.stubEnv('JWT_SECRET', TEST_SECRET);
    const token = await signToken(user);
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('JWT_SECRET', undefined);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await GET(req(token));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal server error' });
  });
});
