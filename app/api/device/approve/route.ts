import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { withAuth } from '@/lib/middleware';
import { approvePairing } from '@/lib/device-pairing';

/** Link a pairing code shown on a watch to the logged-in user. */
export async function POST(req: NextRequest) {
  return withAuth(req, async (_req, user) => {
    // A paired device must not be able to pair further devices by itself.
    if (user.device) {
      return NextResponse.json({ error: 'Approve devices from a web session' }, { status: 403 });
    }
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }
    const { user_code: userCode } = body as { user_code?: unknown };
    if (typeof userCode !== 'string' || !userCode) {
      return NextResponse.json({ error: 'user_code is required' }, { status: 400 });
    }

    try {
      const db = await getDb();
      const result = await approvePairing(db, user.userId, userCode);
      switch (result.status) {
        case 'approved':
          return NextResponse.json({ message: 'Device approved' });
        case 'not_found':
          return NextResponse.json({ error: 'Unknown or expired code' }, { status: 404 });
        case 'already_used':
          return NextResponse.json({ error: 'Code already used' }, { status: 409 });
        case 'rate_limited':
          return NextResponse.json(
            { error: 'Too many attempts' },
            { status: 429, headers: { 'Retry-After': String(result.retryAfter) } }
          );
      }
    } catch (error) {
      console.error(error);
      return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
  });
}
