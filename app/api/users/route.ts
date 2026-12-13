import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { withAuth } from '@/lib/middleware';
import { findOrCreatePlayer, normalizeUsername, searchUsers } from '@/lib/players';

export async function GET(req: NextRequest) {
  return withAuth(req, async () => {
    const q = req.nextUrl.searchParams.get('q') ?? '';
    const limitParam = req.nextUrl.searchParams.get('limit');
    const limit = limitParam ? parseInt(limitParam, 10) : 20;

    const db = await getDb();
    const users = await searchUsers(db, q, Number.isFinite(limit) ? limit : 20);

    return NextResponse.json({
      users: users.map((u) => ({
        id: u.id,
        username: u.username,
        is_guest: Boolean(u.is_guest),
      })),
    });
  });
}

/** Find or create a player by username (guest account if new). */
export async function POST(req: NextRequest) {
  return withAuth(req, async () => {
    const body = await req.json();
    const username = normalizeUsername(String(body.username ?? ''));

    if (!username) {
      return NextResponse.json({ error: 'Username is required' }, { status: 400 });
    }

    try {
      const db = await getDb();
      const player = await findOrCreatePlayer(db, username);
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
