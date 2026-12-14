import { NextRequest, NextResponse } from 'next/server';
import { checkToken, requestToken } from '@/lib/middleware';

/**
 * The current user, or `{ user: null }` without a valid token. A valid
 * device token whose device was revoked (or that predates device records)
 * gets 401 instead, so a watch knows it has to pair again.
 */
export async function GET(req: NextRequest) {
  const token = requestToken(req);
  if (!token) return NextResponse.json({ user: null });
  let check;
  try {
    check = await checkToken(token);
  } catch (error) {
    // Server misconfiguration (e.g. JWT_SECRET missing in production) or a
    // database error during the device check.
    console.error(error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
  if (check.status === 'device_revoked') {
    return NextResponse.json({ error: 'Invalid token' }, { status: 401 });
  }
  const user = check.status === 'ok' ? check.user : null;
  return NextResponse.json({ user: user ? { userId: user.userId, username: user.username, email: user.email } : null });
}
