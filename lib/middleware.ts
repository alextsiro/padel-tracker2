import { NextRequest, NextResponse } from 'next/server';
import { verifyToken, type JWTPayload } from './auth';
import { getDb } from './db';
import { isDeviceActive } from './devices';

/** The bearer token, or else the `auth_token` cookie, of a request. */
export function requestToken(req: NextRequest): string | undefined {
  const bearer = req.headers.get('authorization');
  return (bearer?.startsWith('Bearer ') ? bearer.slice(7) : undefined) ?? req.cookies.get('auth_token')?.value;
}

export type TokenCheck =
  | { status: 'ok'; user: JWTPayload }
  /** Malformed, tampered with or expired. */
  | { status: 'invalid' }
  /** A valid device token whose device is revoked, unknown or from before #109. */
  | { status: 'device_revoked' };

/**
 * Verify a token and, for a device token, check its `devices` row (#109).
 * Web session tokens never touch the database. Throws on server
 * misconfiguration (JWT_SECRET missing in production) or a database error.
 */
export async function checkToken(token: string): Promise<TokenCheck> {
  const user = await verifyToken(token);
  if (!user) return { status: 'invalid' };
  if (user.device && !(await isDeviceActive(await getDb(), user))) return { status: 'device_revoked' };
  return { status: 'ok', user };
}

export async function withAuth(
  req: NextRequest,
  handler: (req: NextRequest, user: JWTPayload) => Promise<NextResponse>
) {
  const token = requestToken(req);
  if (!token) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  let check;
  try {
    check = await checkToken(token);
  } catch (error) {
    // Server misconfiguration (e.g. JWT_SECRET missing in production) or the
    // database failing during a device check.
    console.error(error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
  if (check.status !== 'ok') {
    return NextResponse.json({ error: 'Invalid token' }, { status: 401 });
  }
  return handler(req, check.user);
}
