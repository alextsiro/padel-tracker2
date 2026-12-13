import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { withAuth } from '@/lib/middleware';
import {
  deleteMatch,
  MatchInputError,
  parseMatchId,
  updateMatch,
  validateMatchInput,
  type MatchChange,
} from '@/lib/matches';

type Ctx = { params: Promise<{ id: string }> };

// Only the user who recorded a match (created_by) may change it.
// 401 without a session, 400 for an id that is not a whole number of at
// least 1 (like /api/players/[id]) or an invalid body, 404 for an unknown
// match and 403 for a match recorded by someone else.

function invalidId() {
  return NextResponse.json({ error: 'Invalid match id' }, { status: 400 });
}

/** The 404/403 response for a refused change. */
function refused(status: Exclude<MatchChange<object>['status'], 'ok'>): NextResponse {
  if (status === 'not_found') {
    return NextResponse.json({ error: 'Match not found' }, { status: 404 });
  }
  return NextResponse.json(
    { error: 'Only the user who recorded this match can change it' },
    { status: 403 }
  );
}

/** Replace the four players and the sets. Takes the same body as POST /api/matches. */
export async function PATCH(req: NextRequest, ctx: Ctx) {
  return withAuth(req, async (req, user) => {
    const id = parseMatchId((await ctx.params).id);
    if (id === null) return invalidId();

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const validation = validateMatchInput(body);
    if (!validation.ok) {
      return NextResponse.json({ error: validation.error }, { status: 400 });
    }

    const db = await getDb();
    try {
      const result = await updateMatch(db, id, validation.input, user.userId);
      if (result.status !== 'ok') return refused(result.status);
      return NextResponse.json({
        message: 'Match updated',
        matchId: result.matchId,
        players: result.players,
      });
    } catch (err) {
      if (err instanceof MatchInputError) {
        return NextResponse.json({ error: err.message }, { status: 400 });
      }
      console.error('Failed to update match:', err);
      return NextResponse.json({ error: 'Failed to update match' }, { status: 500 });
    }
  });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  return withAuth(req, async (_req, user) => {
    const id = parseMatchId((await ctx.params).id);
    if (id === null) return invalidId();

    const db = await getDb();
    try {
      const result = await deleteMatch(db, id, user.userId);
      if (result.status !== 'ok') return refused(result.status);
      return NextResponse.json({ message: 'Match deleted', matchId: result.matchId });
    } catch (err) {
      console.error('Failed to delete match:', err);
      return NextResponse.json({ error: 'Failed to delete match' }, { status: 500 });
    }
  });
}
