import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { withAuth } from '@/lib/middleware';
import { getPlayerProfile, parsePlayerId } from '@/lib/stats';

// Needs a session, like every other /api data route (/api/leaderboard,
// /api/matches, /api/users). Negative ids (legacy name-only players) are
// well-formed but have no profile, so they get 404.
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return withAuth(req, async () => {
    const { id: rawId } = await ctx.params;
    const id = parsePlayerId(rawId);
    if (id === null) {
      return NextResponse.json({ error: 'Invalid player id' }, { status: 400 });
    }
    const db = await getDb();
    const profile = await getPlayerProfile(db, id);
    if (!profile) {
      return NextResponse.json({ error: 'Player not found' }, { status: 404 });
    }
    return NextResponse.json(profile);
  });
}
