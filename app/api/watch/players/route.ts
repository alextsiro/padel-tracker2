import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { withAuth } from '@/lib/middleware';
import { getWatchPlayers } from '@/lib/stats';

export async function GET(req: NextRequest) {
  return withAuth(req, async (_req, user) => {
    const db = await getDb();
    return NextResponse.json({ players: await getWatchPlayers(db, user.userId) });
  });
}
