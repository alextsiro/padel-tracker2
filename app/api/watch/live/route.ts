import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { listWatchLiveMatches } from '@/lib/live-match-read';
import { startLiveMatch } from '@/lib/live-match-routes';
import { withAuth } from '@/lib/middleware';

// CORS and preflight requests are handled by proxy.ts, as for every /api route.

/** The caller's live matches as partner or opponent (#190). */
export async function GET(req: NextRequest) {
  return withAuth(req, async (_req, user) => {
    const db = await getDb();
    return NextResponse.json({ matches: await listWatchLiveMatches(db, user.userId) });
  });
}

/** Starts or updates the caller's live match (#189). */
export async function POST(req: NextRequest) {
  return withAuth(req, startLiveMatch);
}
