import { NextRequest } from 'next/server';
import { endLiveMatch } from '@/lib/live-match-routes';
import { withAuth } from '@/lib/middleware';

// Ends the caller's live match (#189); idempotent.
export async function POST(req: NextRequest) {
  return withAuth(req, endLiveMatch);
}
