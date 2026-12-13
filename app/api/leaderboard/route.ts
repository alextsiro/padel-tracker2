import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { withAuth } from '@/lib/middleware';
import { computeLeaderboard } from '@/lib/stats';

export async function GET(req: NextRequest) {
  return withAuth(req, async () => {
    const db = await getDb();
    const leaderboard = await computeLeaderboard(db);
    return NextResponse.json({ leaderboard });
  });
}
