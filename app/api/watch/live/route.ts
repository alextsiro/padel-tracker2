import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { listWatchLiveMatches } from '@/lib/live-match-read';
import { withAuth } from '@/lib/middleware';

/** The caller's live matches as partner or opponent (#190). */
export async function GET(req: NextRequest) {
  return withAuth(req, async (_req, user) => {
    const db = await getDb();
    return NextResponse.json({ matches: await listWatchLiveMatches(db, user.userId) });
  });
}
