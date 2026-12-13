import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { withAuth } from '@/lib/middleware';
import { resolvePlayer, type PlayerInput } from '@/lib/players';

type MatchBody = {
  team1_player1: PlayerInput | string;
  team1_player2: PlayerInput | string;
  team2_player1: PlayerInput | string;
  team2_player2: PlayerInput | string;
  team1_sets: number;
  team2_sets: number;
};

export async function POST(req: NextRequest) {
  return withAuth(req, async (req, user) => {
    let body: MatchBody;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const { team1_sets, team2_sets } = body;

    if (
      body.team1_player1 == null ||
      body.team1_player2 == null ||
      body.team2_player1 == null ||
      body.team2_player2 == null
    ) {
      return NextResponse.json({ error: 'All four players are required' }, { status: 400 });
    }

    if (team1_sets === undefined || team2_sets === undefined) {
      return NextResponse.json({ error: 'Sets are required' }, { status: 400 });
    }

    const t1 = Number(team1_sets);
    const t2 = Number(team2_sets);

    if (!Number.isFinite(t1) || !Number.isFinite(t2)) {
      return NextResponse.json({ error: 'Sets must be valid numbers' }, { status: 400 });
    }

    if (t1 < 0 || t2 < 0 || !Number.isInteger(t1) || !Number.isInteger(t2)) {
      return NextResponse.json({ error: 'Sets must be non-negative integers' }, { status: 400 });
    }

    if (t1 > 20 || t2 > 20) {
      return NextResponse.json({ error: 'Sets must be at most 20' }, { status: 400 });
    }

    const db = await getDb();

    let players;
    try {
      players = await Promise.all([
        resolvePlayer(db, body.team1_player1),
        resolvePlayer(db, body.team1_player2),
        resolvePlayer(db, body.team2_player1),
        resolvePlayer(db, body.team2_player2),
      ]);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid player';
      return NextResponse.json({ error: message }, { status: 400 });
    }

    const ids = players.map((p) => p.id);
    if (new Set(ids).size !== 4) {
      return NextResponse.json(
        { error: 'All four players must be different people' },
        { status: 400 }
      );
    }

    const [p11, p12, p21, p22] = players;

    try {
      const result = await db.execute({
        sql: `INSERT INTO matches
              (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by)
              VALUES (?, ?, ?, ?, ?, ?, ?)`,
        args: [p11.username, p12.username, p21.username, p22.username, t1, t2, user.userId],
      });

      const matchId = Number(result.lastInsertRowid);

      const links: { userId: number; team: number; position: number }[] = [
        { userId: p11.id, team: 1, position: 1 },
        { userId: p12.id, team: 1, position: 2 },
        { userId: p21.id, team: 2, position: 1 },
        { userId: p22.id, team: 2, position: 2 },
      ];

      for (const link of links) {
        await db.execute({
          sql: `INSERT INTO match_players (match_id, user_id, team, position) VALUES (?, ?, ?, ?)`,
          args: [matchId, link.userId, link.team, link.position],
        });
      }

      return NextResponse.json(
        {
          message: 'Match recorded',
          matchId,
          players: players.map((p) => ({ id: p.id, username: p.username })),
        },
        { status: 201 }
      );
    } catch (err) {
      console.error('Failed to record match:', err);
      return NextResponse.json({ error: 'Failed to record match' }, { status: 500 });
    }
  });
}

export async function GET(req: NextRequest) {
  return withAuth(req, async () => {
    const db = await getDb();
    const { rows: matches } = await db.execute(`
      SELECT m.*, u.username as recorded_by
      FROM matches m
      JOIN users u ON m.created_by = u.id
      ORDER BY m.created_at DESC
      LIMIT 50
    `);

    return NextResponse.json({ matches });
  });
}
