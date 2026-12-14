import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Client } from '@libsql/client';
import { freshDb, insertMatch } from '../helpers';
import { findOrCreatePlayer } from '../../lib/players';
import { backfillMatchPlayers, computeLeaderboard, type LeaderboardEntry } from '../../lib/stats';

// Guests are hashed at bcrypt cost 4 instead of 10, so creating dozens of
// them stays fast on a busy machine (#122). No test here checks a password.
vi.mock('bcryptjs', () => import('../fast-bcrypt'));

// Own file, so its own database (#80): a legacy match with a name the player
// name rules reject is linked whole or not at all.
let db: Client;
let creator: number;
let shortMatch: number;
let longMatch: number;
let blankMatch: number;
let laterMatch: number;
const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

beforeAll(async () => {
  db = await freshDb();
  creator = (await findOrCreatePlayer(db, 'AtoCreator')).id;
  // A 1-character name in the second slot: the first slot would be linked
  // before the bad slot is reached if the match were written slot by slot.
  shortMatch = await insertMatch(db, ['AtoAnn', 'X', 'AtoBen', 'AtoCid'], [2, 1], creator);
  longMatch = await insertMatch(db, ['AtoAnn', 'AtoBen', 'L'.repeat(41), 'AtoCid'], [0, 2], creator);
  blankMatch = await insertMatch(db, ['AtoAnn', 'AtoBen', 'AtoCid', '   '], [1, 1], creator);
  // A later legacy match with valid names only. AtoAnn plays in it too, in
  // another spelling, so the backfill creates a user for her.
  laterMatch = await insertMatch(db, ['AtoDee', 'AtoEli', 'ATOANN ', 'AtoGus'], [2, 0], creator);
});

afterAll(() => {
  warn.mockRestore();
});

function entry(board: LeaderboardEntry[], name: string): LeaderboardEntry | undefined {
  return board.find((e) => e.player_name === name);
}

/** All rows whose name has this lowercase key; a player must have one. */
function rowsFor(board: LeaderboardEntry[], key: string): LeaderboardEntry[] {
  return board.filter((e) => e.player_name.trim().toLowerCase() === key);
}

async function linkCount(matchId: number): Promise<number> {
  const { rows } = await db.execute({
    sql: `SELECT COUNT(*) as n FROM match_players WHERE match_id = ?`,
    args: [matchId],
  });
  return Number(rows[0].n);
}

describe('backfillMatchPlayers with an unlinkable legacy match', () => {
  it('counts the unlinkable matches for their players before the backfill', async () => {
    const board = await computeLeaderboard(db);
    const ann = rowsFor(board, 'atoann');
    expect(ann).toHaveLength(1);
    expect(ann[0]).toMatchObject({ matches_played: 4, wins: 1, draws: 1, losses: 2 });
    expect(entry(board, 'X')).toMatchObject({ matches_played: 1, wins: 1 });
  });

  it('skips the unlinkable matches whole and links the later one', async () => {
    expect(await backfillMatchPlayers(db)).toBe(1);

    expect(await linkCount(shortMatch)).toBe(0);
    expect(await linkCount(longMatch)).toBe(0);
    expect(await linkCount(blankMatch)).toBe(0);
    expect(await linkCount(laterMatch)).toBe(4);
    expect(warn).toHaveBeenCalledTimes(3);
  });

  it('keeps the unlinkable matches for all their players after the backfill', async () => {
    const board = await computeLeaderboard(db);
    // One row for AtoAnn, her linked user, with the unlinked matches too (#80).
    const ann = rowsFor(board, 'atoann');
    expect(ann).toHaveLength(1);
    expect(ann[0]).toMatchObject({ matches_played: 4, wins: 1, draws: 1, losses: 2 });
    expect(ann[0].user_id).toBeGreaterThan(0);
    expect(entry(board, 'AtoBen')).toMatchObject({ matches_played: 3 });
    expect(entry(board, 'AtoCid')).toMatchObject({ matches_played: 3 });
    expect(entry(board, 'X')).toMatchObject({ matches_played: 1, wins: 1 });

    const dee = entry(board, 'AtoDee');
    expect(dee).toMatchObject({ matches_played: 1, wins: 1 });
    expect(dee?.user_id).toBeGreaterThan(0);
  });

  it('creates no guest for a match it leaves unlinked', async () => {
    const { rows } = await db.execute(
      `SELECT username FROM users WHERE username IN ('AtoBen', 'AtoCid') OR LENGTH(username) < 2`
    );
    expect(rows).toHaveLength(0);
  });

  it('leaves the unlinkable matches alone on the next run', async () => {
    expect(await backfillMatchPlayers(db)).toBe(0);
    expect(await linkCount(shortMatch)).toBe(0);
  });
});

describe('backfillMatchPlayers with a database error on one match', () => {
  it('writes nothing for that match and links the next one', async () => {
    const failing = await insertMatch(db, ['ErrAnn', 'ErrBen', 'ErrCid', 'ErrDee'], [2, 0], creator);
    const next = await insertMatch(db, ['NxtAnn', 'NxtBen', 'NxtCid', 'NxtDee'], [0, 2], creator);
    const batch = vi.spyOn(db, 'batch').mockRejectedValueOnce(new Error('UNIQUE constraint failed'));
    warn.mockClear();
    try {
      expect(await backfillMatchPlayers(db)).toBe(1);
    } finally {
      batch.mockRestore();
    }

    expect(await linkCount(failing)).toBe(0);
    expect(await linkCount(next)).toBe(4);
    expect(warn).toHaveBeenCalledWith(
      `match_players backfill could not link match ${failing}:`,
      expect.any(Error)
    );
    const { rows } = await db.execute(`SELECT id FROM users WHERE username LIKE 'Err%'`);
    expect(rows).toHaveLength(0);

    // The match still counts through the legacy fallback, and the next run links it.
    expect(entry(await computeLeaderboard(db), 'ErrAnn')).toMatchObject({ matches_played: 1, wins: 1 });
    expect(await backfillMatchPlayers(db)).toBe(1);
    expect(await linkCount(failing)).toBe(4);
  });

  it('gives two names with one guest email a single guest and link', async () => {
    const match = await insertMatch(db, ['Mia-Rose', 'Mia Rose', 'MixCid', 'MixDee'], [1, 0], creator);
    expect(await backfillMatchPlayers(db)).toBe(1);
    expect(await linkCount(match)).toBe(3);
    const { rows } = await db.execute(`SELECT username FROM users WHERE username LIKE 'Mia%'`);
    expect(rows.map((r) => r.username)).toEqual(['Mia-Rose']);
  });
});
