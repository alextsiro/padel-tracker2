import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from './auth';

export async function withAuth(
  req: NextRequest,
  handler: (req: NextRequest, user: { userId: number; username: string; email: string }) => Promise<NextResponse>
) {
  const bearer = req.headers.get('authorization');
  const token =
    (bearer?.startsWith('Bearer ') ? bearer.slice(7) : undefined) ??
    req.cookies.get('auth_token')?.value;
  if (!token) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  let user;
  try {
    user = await verifyToken(token);
  } catch (error) {
    // Server misconfiguration (e.g. JWT_SECRET missing in production).
    console.error(error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
  if (!user) {
    return NextResponse.json({ error: 'Invalid token' }, { status: 401 });
  }
  return handler(req, user);
}
