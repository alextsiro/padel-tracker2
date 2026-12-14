import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { withAuth } from '@/lib/middleware';
import { findOrCreatePlayer, normalizeUsername, searchUsers } from '@/lib/players';

export async function GET(req: NextRequest) {
  return withAuth(req, async (_req, user) => {
    const q = req.nextUrl.searchParams.get('q') ?? '';
    const limitParam = req.nextUrl.searchParams.get('limit');
    const limit = limitParam ? parseInt(limitParam, 10) : 20;

    const db = await getDb();
    const users = await searchUsers(db, q, Number.isFinite(limit) ? limit : 20, user.userId);

    return NextResponse.json({
      users: users.map((u) => ({
        id: u.id,
        username: u.username,
        is_guest: Boolean(u.is_guest),
      })),
    });
  });
}

/**
 * Find a player by username (a registered account, else one of the caller's
 * own guests), or create a guest that belongs to the caller.
 */
export async function POST(req: NextRequest) {
  return withAuth(req, async (_req, user) => {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }
    // Valid JSON that is not an object (null, a string, an array) has no
    // username field to read; reject it the same way.
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const { username: rawUsername } = body as { username?: unknown };
    const username = normalizeUsername(String(rawUsername ?? ''));

    if (!username) {
      return NextResponse.json({ error: 'Username is required' }, { status: 400 });
    }

    try {
      const db = await getDb();
      const player = await findOrCreatePlayer(db, username, user.userId);
      return NextResponse.json(
        {
          id: player.id,
          username: player.username,
          is_guest: Boolean(player.is_guest),
          created: player.created,
        },
        { status: player.created ? 201 : 200 }
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not resolve player';
      return NextResponse.json({ error: message }, { status: 400 });
    }
  });
}
