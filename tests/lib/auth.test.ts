import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const cookieStore = new Map<string, string>();
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      cookieStore.has(name) ? { name, value: cookieStore.get(name) } : undefined,
  }),
}));

import { getSession, signToken, verifyToken } from '../../lib/auth';
import { withAuth } from '../../lib/middleware';

const user = { userId: 7, username: 'Alex', email: 'alex@test.com' };

beforeEach(() => {
  cookieStore.clear();
});

describe('tokens', () => {
  it('round-trips a signed payload', async () => {
    const token = await signToken(user);
    expect(await verifyToken(token)).toMatchObject(user);
  });

  it('rejects a tampered or malformed token', async () => {
    const token = await signToken(user);
    expect(await verifyToken(token.slice(0, -2) + 'xx')).toBeNull();
    expect(await verifyToken('not-a-token')).toBeNull();
  });
});

describe('getSession', () => {
  it('returns null without a cookie', async () => {
    expect(await getSession()).toBeNull();
  });

  it('reads the auth_token cookie', async () => {
    cookieStore.set('auth_token', await signToken(user));
    expect(await getSession()).toMatchObject(user);
  });
});

describe('withAuth', () => {
  const handler = vi.fn(async (_req: NextRequest, u: typeof user) =>
    NextResponse.json({ id: u.userId })
  );

  beforeEach(() => {
    handler.mockClear();
  });

  it('returns 401 without a token', async () => {
    const res = await withAuth(new NextRequest('http://test/api/me'), handler);
    expect(res.status).toBe(401);
    expect(handler).not.toHaveBeenCalled();
  });

  it('returns 401 for an invalid token', async () => {
    const req = new NextRequest('http://test/api/me', {
      headers: { authorization: 'Bearer nope' },
    });
    expect((await withAuth(req, handler)).status).toBe(401);
  });

  it('accepts a bearer token', async () => {
    const req = new NextRequest('http://test/api/me', {
      headers: { authorization: `Bearer ${await signToken(user)}` },
    });
    const res = await withAuth(req, handler);
    expect(await res.json()).toEqual({ id: 7 });
  });

  it('accepts the auth cookie', async () => {
    const req = new NextRequest('http://test/api/me', {
      headers: { cookie: `auth_token=${await signToken(user)}` },
    });
    expect((await withAuth(req, handler)).status).toBe(200);
  });
});
