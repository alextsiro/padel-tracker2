import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getWatchLiveMatch, parseLiveMatchId } from '@/lib/live-match-read';
import { withAuth } from '@/lib/middleware';

/**
 * The read-only score of one live match for its partner or an opponent
 * (#190). 404 alike for a missing, ended or stale match and for a caller who
 * is not one of its players; 400 for a malformed id.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return withAuth(req, async (_req, user) => {
    const id = parseLiveMatchId((await ctx.params).id);
    if (id === null) {
      return NextResponse.json({ error: 'Invalid live match id' }, { status: 400 });
    }
    const db = await getDb();
    const match = await getWatchLiveMatch(db, id, user.userId);
    if (!match) {
      return NextResponse.json({ error: 'Live match not found' }, { status: 404 });
    }
    return NextResponse.json(match);
  });
}
