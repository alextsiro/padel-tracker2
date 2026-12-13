import type { Client, Row } from '@libsql/client';
import { resolvePlayer, type PlayerInput, type PlayerRef } from './players';

export type PlayerSlot = PlayerInput | string;

export type MatchInput = {
  team1_player1: PlayerSlot;
  team1_player2: PlayerSlot;
  team2_player1: PlayerSlot;
  team2_player2: PlayerSlot;
  team1Sets: number;
  team2Sets: number;
};

export type MatchValidation =
  | { ok: true; input: MatchInput }
  | { ok: false; error: string };

export type RecordedMatch = {
  matchId: number;
  players: { id: number; username: string }[];
};

/** A problem with the submitted match that the client can fix (HTTP 400). */
export class MatchInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MatchInputError';
  }
}

export const MAX_SETS = 20;

/**
 * Check the shape of a match request body. Players are only checked for
 * presence here; `recordMatch()` resolves them and checks they are distinct.
 */
export function validateMatchInput(body: unknown): MatchValidation {
  const b = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;

  if (
    b.team1_player1 == null ||
    b.team1_player2 == null ||
    b.team2_player1 == null ||
    b.team2_player2 == null
  ) {
    return { ok: false, error: 'All four players are required' };
  }

  if (b.team1_sets === undefined || b.team2_sets === undefined) {
    return { ok: false, error: 'Sets are required' };
  }

  const t1 = Number(b.team1_sets);
  const t2 = Number(b.team2_sets);

  if (!Number.isFinite(t1) || !Number.isFinite(t2)) {
    return { ok: false, error: 'Sets must be valid numbers' };
  }

  if (t1 < 0 || t2 < 0 || !Number.isInteger(t1) || !Number.isInteger(t2)) {
    return { ok: false, error: 'Sets must be non-negative integers' };
  }

  if (t1 > MAX_SETS || t2 > MAX_SETS) {
    return { ok: false, error: `Sets must be at most ${MAX_SETS}` };
  }

  return {
    ok: true,
    input: {
      team1_player1: b.team1_player1 as PlayerSlot,
      team1_player2: b.team1_player2 as PlayerSlot,
      team2_player1: b.team2_player1 as PlayerSlot,
      team2_player2: b.team2_player2 as PlayerSlot,
      team1Sets: t1,
      team2Sets: t2,
    },
  };
}

/**
 * Resolve the four players (creating guests for new names), check they are
 * four different people, then write the match and its four player links in
 * one atomic write batch. Throws `MatchInputError` for bad players; any other
 * error is a database failure and leaves nothing behind.
 */
export async function recordMatch(
  db: Client,
  input: MatchInput,
  createdBy: number
): Promise<RecordedMatch> {
  let players: PlayerRef[];
  try {
    players = await Promise.all([
      resolvePlayer(db, input.team1_player1),
      resolvePlayer(db, input.team1_player2),
      resolvePlayer(db, input.team2_player1),
      resolvePlayer(db, input.team2_player2),
    ]);
  } catch (err) {
    throw new MatchInputError(err instanceof Error ? err.message : 'Invalid player');
  }

  if (new Set(players.map((p) => p.id)).size !== 4) {
    throw new MatchInputError('All four players must be different people');
  }

  const [p11, p12, p21, p22] = players;
  const links = [
    { player: p11, team: 1, position: 1 },
    { player: p12, team: 1, position: 2 },
    { player: p21, team: 2, position: 1 },
    { player: p22, team: 2, position: 2 },
  ];

  // One write batch runs as a single transaction: if any link fails, the
  // match row is rolled back too. It also stays on the client's own
  // connection, unlike an interactive transaction, so concurrent requests on
  // a local file database do not hit SQLITE_BUSY. The links cannot use
  // last_insert_rowid() (it changes after the first link), so they take the
  // newest match id, which the write lock keeps stable within the batch.
  const results = await db.batch(
    [
      {
        sql: `INSERT INTO matches
              (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by)
              VALUES (?, ?, ?, ?, ?, ?, ?)`,
        args: [
          p11.username,
          p12.username,
          p21.username,
          p22.username,
          input.team1Sets,
          input.team2Sets,
          createdBy,
        ],
      },
      ...links.map((link) => ({
        sql: `INSERT INTO match_players (match_id, user_id, team, position)
              VALUES ((SELECT MAX(id) FROM matches), ?, ?, ?)`,
        args: [link.player.id, link.team, link.position],
      })),
    ],
    'write'
  );

  return {
    matchId: Number(results[0].lastInsertRowid),
    players: players.map((p) => ({ id: p.id, username: p.username })),
  };
}

/** The 50 most recent matches with the username of whoever recorded each. */
export async function listRecentMatches(db: Client): Promise<Row[]> {
  const { rows } = await db.execute(`
    SELECT m.*, u.username as recorded_by
    FROM matches m
    JOIN users u ON m.created_by = u.id
    ORDER BY m.created_at DESC
    LIMIT 50
  `);
  return rows;
}
