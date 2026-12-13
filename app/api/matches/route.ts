import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { withAuth } from '@/lib/middleware';
import {
  listMatchesPage,
  MatchInputError,
  parseClientId,
  parsePagination,
  submitMatch,
  validateMatchInput,
} from '@/lib/matches';

export async function POST(req: NextRequest) {
  return withAuth(req, async (req, user) => {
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

    const key = parseClientId(req.headers.get('idempotency-key'), body);
    if (!key.ok) {
      return NextResponse.json({ error: key.error }, { status: 400 });
    }

    const db = await getDb();

    try {
      const { match, created } = await submitMatch(db, validation.input, user.userId, key.clientId);
      return NextResponse.json(
        {
          message: created ? 'Match recorded' : 'Match already recorded',
          matchId: match.matchId,
          players: match.players,
        },
        { status: created ? 201 : 200 }
      );
    } catch (err) {
      if (err instanceof MatchInputError) {
        return NextResponse.json({ error: err.message }, { status: 400 });
      }
      console.error('Failed to record match:', err);
      return NextResponse.json({ error: 'Failed to record match' }, { status: 500 });
    }
  });
}

export async function GET(req: NextRequest) {
  return withAuth(req, async (req) => {
    const params = req.nextUrl.searchParams;
    const parsed = parsePagination(params.get('page'), params.get('pageSize'));
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }
    const db = await getDb();
    const result = await listMatchesPage(db, parsed.pagination);
    return NextResponse.json(result);
  });
}
