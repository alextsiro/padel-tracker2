import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { getDb } from '@/lib/db';
import { signToken } from '@/lib/auth';

export async function POST(req: NextRequest) {
  try {
    // A body that is not JSON is a client error, not a server error.
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }
    // Valid JSON that is not an object (null, a string, a number, an array)
    // has no fields to read; reject it the same way, as POST /api/users does.
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }
    // The fields are typed as strings below, so check that at runtime: a
    // number or object would otherwise reach bcrypt or SQL and return 500.
    for (const field of ['email', 'password'] as const) {
      const value = (body as Record<string, unknown>)[field];
      if (value !== undefined && typeof value !== 'string') {
        return NextResponse.json({ error: `${field} must be a string` }, { status: 400 });
      }
    }
    const { email, password } = body as { email?: string; password?: string };

    if (!email || !password) {
      return NextResponse.json({ error: 'Email and password are required' }, { status: 400 });
    }

    const db = await getDb();
    // Match case-insensitively, like register. The UNIQUE constraint on
    // email is case-sensitive, so older rows may differ only by case: prefer
    // the exact spelling, then a full account over a guest, then the oldest.
    const result = await db.execute({
      sql: `SELECT * FROM users WHERE LOWER(email) = LOWER(?)
            ORDER BY CASE WHEN email = ? THEN 0 ELSE 1 END, COALESCE(is_guest, 0), id
            LIMIT 1`,
      args: [email, email],
    });
    const user = result.rows[0] as unknown as {
      id: number; username: string; email: string; password: string; is_guest?: number;
    } | undefined;

    if (!user) {
      return NextResponse.json({ error: 'Invalid email or password' }, { status: 401 });
    }

    if (Number(user.is_guest) === 1) {
      return NextResponse.json(
        { error: 'This is a guest player profile. Register a full account to sign in.' },
        { status: 403 }
      );
    }

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) {
      return NextResponse.json({ error: 'Invalid email or password' }, { status: 401 });
    }

    const token = await signToken({ userId: user.id, username: user.username, email: user.email });

    const response = NextResponse.json({ message: 'Logged in', username: user.username, userId: user.id, email: user.email, token });
    response.cookies.set('auth_token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 7,
      path: '/',
    });
    return response;
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
