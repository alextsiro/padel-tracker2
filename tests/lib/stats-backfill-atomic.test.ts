import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Client } from '@libsql/client';
import { freshDb, insertMatch } from '../helpers';
import { findOrCreatePlayer } from '../../lib/players';
import { backfillMatchPlayers, computeLeaderboard, type LeaderboardEntry } from '../../lib/stats';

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
  // A later legacy match with valid names only.
  laterMatch = await insertMatch(db, ['AtoDee', 'AtoEli', 'AtoFay', 'AtoGus'], [2, 0], creator);
});

afterAll(() => {
  warn.mockRestore();
});

function entry(board: LeaderboardEntry[], name: string): LeaderboardEntry | undefined {
  return board.find((e) => e.player_name === name);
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
    expect(entry(board, 'AtoAnn')).toMatchObject({ matches_played: 3, wins: 1, draws: 1, losses: 1 });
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
    const ann = entry(board, 'AtoAnn');
    expect(ann).toMatchObject({ matches_played: 3, wins: 1, draws: 1, losses: 1 });
    expect(ann?.user_id).toBeLessThan(0);
    expect(entry(board, 'AtoBen')).toMatchObject({ matches_played: 3 });
    expect(entry(board, 'AtoCid')).toMatchObject({ matches_played: 3 });
    expect(entry(board, 'X')).toMatchObject({ matches_played: 1, wins: 1 });

    const dee = entry(board, 'AtoDee');
    expect(dee).toMatchObject({ matches_played: 1, wins: 1 });
    expect(dee?.user_id).toBeGreaterThan(0);
  });

  it('creates no guest for a match it leaves unlinked', async () => {
    const { rows } = await db.execute(
      `SELECT username FROM users WHERE username IN ('AtoAnn', 'AtoBen', 'AtoCid') OR LENGTH(username) < 2`
    );
    expect(rows).toHaveLength(0);
  });

  it('leaves the unlinkable matches alone on the next run', async () => {
    expect(await backfillMatchPlayers(db)).toBe(0);
    expect(await linkCount(shortMatch)).toBe(0);
  });
});
