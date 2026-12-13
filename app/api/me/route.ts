import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/auth';

export async function GET(req: NextRequest) {
  const bearer = req.headers.get('authorization');
  const token =
    (bearer?.startsWith('Bearer ') ? bearer.slice(7) : undefined) ??
    req.cookies.get('auth_token')?.value;
  if (!token) return NextResponse.json({ user: null });
  let user;
  try {
    user = await verifyToken(token);
  } catch (error) {
    // Server misconfiguration (e.g. JWT_SECRET missing in production).
    console.error(error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
  return NextResponse.json({ user: user ? { userId: user.userId, username: user.username, email: user.email } : null });
}
