import { NextRequest } from 'next/server';
import { startLiveMatch } from '@/lib/live-match-routes';
import { withAuth } from '@/lib/middleware';

// Starts or updates the caller's live match (#189). CORS and preflight
// requests are handled by proxy.ts, as for every /api route.
export async function POST(req: NextRequest) {
  return withAuth(req, startLiveMatch);
}
