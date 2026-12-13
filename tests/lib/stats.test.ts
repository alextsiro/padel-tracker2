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

describe('computeLeaderboard tie-breaks', () => {
  // Each scenario uses its own players, created in the reverse of the expected
  // order so the result depends on the sort and not on insertion order.
  async function play(
    team1: [string, string],
    team2: [string, string],
    sets: [number, number]
  ): Promise<void> {
    const names: [string, string, string, string] = [...team1, ...team2];
    for (const name of names) {
      if (!ids[name]) ids[name] = (await findOrCreatePlayer(db, name)).id;
    }
    await link(await insertMatch(db, names, sets, ids[names[0]]), names);
  }

  async function order(names: string[]): Promise<string[]> {
    const board = await computeLeaderboard(db);
    return board.map((e) => e.player_name).filter((n) => names.includes(n));
  }

  it('ranks more points first, even with a worse set difference', async () => {
    // Q: 3 points, set difference +4. P: 6 points, set difference +2.
    await play(['PtsQ', 'PtsQ2'], ['PtsX1', 'PtsX2'], [5, 0]);
    await play(['PtsQ', 'PtsQ3'], ['PtsX3', 'PtsX4'], [0, 1]);
    await play(['PtsP', 'PtsP2'], ['PtsX5', 'PtsX6'], [1, 0]);
    await play(['PtsP', 'PtsP3'], ['PtsX7', 'PtsX8'], [1, 0]);
    expect(await order(['PtsP', 'PtsQ'])).toEqual(['PtsP', 'PtsQ']);
  });

  it('breaks a points tie by set difference', async () => {
    // Both 3 points. Q: +1 with 4 sets for. P: +3 with 3 sets for.
    await play(['DiffQ', 'DiffQ2'], ['DiffX1', 'DiffX2'], [4, 3]);
    await play(['DiffP', 'DiffP2'], ['DiffX3', 'DiffX4'], [3, 0]);
    expect(await order(['DiffP', 'DiffQ'])).toEqual(['DiffP', 'DiffQ']);
  });

  it('breaks a points and set difference tie by sets for', async () => {
    // Both 3 points and +1. ForA: 1 set for. ForZ: 3 sets for. ForZ sorts
    // after ForA by name, so only the sets-for level can put it first.
    await play(['ForA', 'ForA2'], ['ForX1', 'ForX2'], [1, 0]);
    await play(['ForZ', 'ForZ2'], ['ForX3', 'ForX4'], [3, 2]);
    expect(await order(['ForZ', 'ForA'])).toEqual(['ForZ', 'ForA']);
  });

  it('breaks a full tie by player name', async () => {
    // Teammates have identical stats. Zed is created first, so has the lower id.
    await play(['NameZed', 'NameAmy'], ['NameX1', 'NameX2'], [2, 1]);
    expect(ids.NameZed).toBeLessThan(ids.NameAmy);
    expect(await order(['NameZed', 'NameAmy'])).toEqual(['NameAmy', 'NameZed']);
  });
});

describe('computeLeaderboard legacy synthetic ids', () => {
  // The synthetic id for an unlinked name is the negated sum of its character
  // codes, so anagrams such as "Amy" and "May" get the same id (#44).
  it.fails('keeps two legacy names with the same synthetic id apart', async () => {
    await insertMatch(db, ['Amy', 'LegacyA', 'May', 'LegacyB'], [2, 0], ids.Alex);
    const board = await computeLeaderboard(db);
    expect(board.find((e) => e.player_name === 'Amy')).toMatchObject({
      matches_played: 1,
      wins: 1,
      losses: 0,
    });
    expect(board.find((e) => e.player_name === 'May')).toMatchObject({
      matches_played: 1,
      wins: 0,
      losses: 1,
    });
  });
});
