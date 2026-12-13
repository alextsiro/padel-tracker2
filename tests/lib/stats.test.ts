import { beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@libsql/client';
import { freshDb, insertMatch } from '../helpers';
import { findOrCreatePlayer } from '../../lib/players';
import { backfillMatchPlayers, computeLeaderboard } from '../../lib/stats';

let db: Client;
const ids: Record<string, number> = {};

async function link(matchId: number, names: [string, string, string, string]) {
  const slots = [
    [1, 1],
    [1, 2],
    [2, 1],
    [2, 2],
  ];
  for (let i = 0; i < 4; i++) {
    await db.execute({
      sql: `INSERT INTO match_players (match_id, user_id, team, position) VALUES (?, ?, ?, ?)`,
      args: [matchId, ids[names[i]], slots[i][0], slots[i][1]],
    });
  }
}

beforeAll(async () => {
  db = await freshDb();
  for (const name of ['Alex', 'Bob', 'Cara', 'Dana']) {
    ids[name] = (await findOrCreatePlayer(db, name)).id;
  }
  const m1: [string, string, string, string] = ['Alex', 'Bob', 'Cara', 'Dana'];
  await link(await insertMatch(db, m1, [2, 1], ids.Alex), m1);
  const m2: [string, string, string, string] = ['Alex', 'Cara', 'Bob', 'Dana'];
  await link(await insertMatch(db, m2, [0, 2], ids.Alex), m2);
  const m3: [string, string, string, string] = ['Alex', 'Dana', 'Bob', 'Cara'];
  await link(await insertMatch(db, m3, [1, 1], ids.Alex), m3);
});

describe('computeLeaderboard', () => {
  it('aggregates wins, draws, losses and sets per user', async () => {
    const board = await computeLeaderboard(db);
    const alex = board.find((e) => e.user_id === ids.Alex);
    expect(alex).toMatchObject({
      player_name: 'Alex',
      matches_played: 3,
      wins: 1,
      draws: 1,
      losses: 1,
      sets_for: 3,
      sets_against: 4,
      set_difference: -1,
      points: 4,
    });
    expect(alex?.win_percentage).toBeCloseTo(33.33, 1);
  });

  it('sorts by points, then set difference', async () => {
    const board = await computeLeaderboard(db);
    // Bob: W, W, D = 7 pts. Dana: L, W, D = 4 pts, diff +1. Alex: 4 pts, diff -1.
    expect(board.map((e) => e.player_name)).toEqual(['Bob', 'Dana', 'Alex', 'Cara']);
  });

  it('rejects linking the same user twice in one match', async () => {
    await expect(
      db.execute({
        sql: `INSERT INTO match_players (match_id, user_id, team, position) VALUES (1, ?, 2, 1)`,
        args: [ids.Alex],
      })
    ).rejects.toThrow();
  });

  it('counts unlinked legacy matches by player name', async () => {
    await insertMatch(db, ['Eve', 'Finn', 'Gus', 'Hana'], [2, 0], ids.Alex);
    const board = await computeLeaderboard(db);
    const eve = board.find((e) => e.player_name === 'Eve');
    expect(eve).toMatchObject({ wins: 1, losses: 0, sets_for: 2 });
    expect(eve?.user_id).toBeLessThan(0);
    expect(board.find((e) => e.player_name === 'Gus')).toMatchObject({ wins: 0, losses: 1 });
  });
});

describe('backfillMatchPlayers', () => {
  it('links legacy matches to users and skips a repeated name', async () => {
    await insertMatch(db, ['Ivy', 'Ivy', 'Alex', 'Bob'], [1, 2], ids.Alex);
    // The Eve match from the previous test plus the Ivy match.
    expect(await backfillMatchPlayers(db)).toBe(2);

    const board = await computeLeaderboard(db);
    const eve = board.find((e) => e.player_name === 'Eve');
    expect(eve?.user_id).toBeGreaterThan(0);
    expect(board.find((e) => e.player_name === 'Ivy')).toMatchObject({ matches_played: 1 });

    expect(await backfillMatchPlayers(db)).toBe(0);
  });
});
