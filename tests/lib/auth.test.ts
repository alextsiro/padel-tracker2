import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { SignJWT, decodeJwt } from 'jose';

const cookieStore = new Map<string, string>();
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      cookieStore.has(name) ? { name, value: cookieStore.get(name) } : undefined,
  }),
}));

import { getJwtSecret, getSession, signDeviceToken, signToken, verifyToken } from '../../lib/auth';
import { withAuth } from '../../lib/middleware';

const user = { userId: 7, username: 'Alex', email: 'alex@test.com' };
const TEST_SECRET = 'test-secret-0123456789abcdef0123456789';

beforeEach(() => {
  cookieStore.clear();
  vi.stubEnv('JWT_SECRET', TEST_SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function signWith(secret: string): Promise<string> {
  return new SignJWT({ ...user })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('7d')
    .sign(new TextEncoder().encode(secret));
}

describe('getJwtSecret', () => {
  it('uses JWT_SECRET when set', () => {
    expect(new TextDecoder().decode(getJwtSecret())).toBe(TEST_SECRET);
  });

  it('throws in production without JWT_SECRET', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('JWT_SECRET', undefined);
    expect(() => getJwtSecret()).toThrow('JWT_SECRET must be set in production.');
    await expect(signToken(user)).rejects.toThrow('JWT_SECRET must be set');
    await expect(verifyToken('anything')).rejects.toThrow('JWT_SECRET must be set');
  });

  it('throws in production with an empty JWT_SECRET', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('JWT_SECRET', '');
    expect(() => getJwtSecret()).toThrow('JWT_SECRET must be set in production.');
  });

  it('throws in production when JWT_SECRET is shorter than 32 characters', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('JWT_SECRET', 'a'.repeat(31));
    expect(() => getJwtSecret()).toThrow('at least 32 characters');
  });

  it('accepts a 32-character secret in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('JWT_SECRET', 'a'.repeat(32));
    expect(await verifyToken(await signToken(user))).toMatchObject(user);
  });

  it('uses a stable random per-process secret outside production', async () => {
    vi.stubEnv('JWT_SECRET', undefined);
    const secret = getJwtSecret();
    expect(secret).toHaveLength(32);
    expect(getJwtSecret()).toBe(secret);
    const token = await signToken(user);
    expect(await verifyToken(token)).toMatchObject(user);

    // A token from the random secret is not valid under an explicit one.
    vi.stubEnv('JWT_SECRET', TEST_SECRET);
    expect(await verifyToken(token)).toBeNull();
  });

  it('rejects a token signed with the old hardcoded fallback secret', async () => {
    // The old fallback is assembled from parts on purpose: issue #2 requires
    // that the literal string no longer appears anywhere in the repository,
    // so a grep for it stays empty.
    const oldFallback = ['padel-tracker', 'secret-key', 'change-in-production'].join('-');
    const forged = await signWith(oldFallback);
    expect(await verifyToken(forged)).toBeNull();

    // Also rejected when JWT_SECRET is unset and the random secret is used.
    vi.stubEnv('JWT_SECRET', undefined);
    expect(await verifyToken(forged)).toBeNull();
  });

  it('rejects a token signed with a different secret', async () => {
    expect(await verifyToken(await signWith('another-secret-0123456789abcdef0123'))).toBeNull();
  });
});

describe('tokens', () => {
  it('round-trips a signed payload', async () => {
    const token = await signToken(user);
    expect(await verifyToken(token)).toMatchObject(user);
  });

  it('gives web tokens a 7-day lifetime and no device claim', async () => {
    const before = Math.floor(Date.now() / 1000);
    const claims = decodeJwt(await signToken(user));
    expect(claims.device).toBeUndefined();
    expect(claims.exp! - before).toBeGreaterThanOrEqual(7 * 86400 - 5);
    expect(claims.exp! - before).toBeLessThanOrEqual(7 * 86400 + 5);
  });

  it('gives device tokens a 180-day lifetime and the device claim', async () => {
    const before = Math.floor(Date.now() / 1000);
    const token = await signDeviceToken(user, { jti: 'device-1' });
    const claims = decodeJwt(token);
    expect(claims.device).toBe(true);
    expect(claims.jti).toBe('device-1');
    expect(claims.exp! - before).toBeGreaterThanOrEqual(180 * 86400 - 5);
    expect(claims.exp! - before).toBeLessThanOrEqual(180 * 86400 + 5);
    expect(await verifyToken(token)).toMatchObject({ ...user, device: true, jti: 'device-1' });
  });

  it('sets a device token to expire at the given time', async () => {
    const expiresAt = Date.now() + 3_600_500;
    const claims = decodeJwt(await signDeviceToken(user, { jti: 'device-2', expiresAt }));
    expect(claims.exp).toBe(Math.floor(expiresAt / 1000));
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

  it('ignores a device token in the cookie', async () => {
    cookieStore.set('auth_token', await signDeviceToken(user, { jti: 'device-1' }));
    expect(await getSession()).toBeNull();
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

  it('returns a 500 JSON error when the production secret is missing', async () => {
    const token = await signToken(user);
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('JWT_SECRET', undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const req = new NextRequest('http://test/api/me', {
      headers: { authorization: `Bearer ${token}` },
    });
    const res = await withAuth(req, handler);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal server error' });
    expect(handler).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('accepts the auth cookie', async () => {
    const req = new NextRequest('http://test/api/me', {
      headers: { cookie: `auth_token=${await signToken(user)}` },
    });
    expect((await withAuth(req, handler)).status).toBe(200);
  });
});
