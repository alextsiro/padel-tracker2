import { beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@libsql/client';
import { freshDb, insertMatch } from '../helpers';
import { findOrCreatePlayer } from '../../lib/players';
import {
  backfillMatchPlayers,
  computeLeaderboard,
  getPlayerProfile,
  parsePlayerId,
  PROFILE_RECENT_MATCHES,
} from '../../lib/stats';

let db: Client;
const ids: Record<string, number> = {};

type Four = [string, string, string, string];

// Every match in this file gets an explicit created_at. With the column
// default (CURRENT_TIMESTAMP, whole seconds) a test's matches only sometimes
// shared a second, so which branches of the profile's newest-first sort ran
// depended on the clock and lib/stats.ts branch coverage changed between runs
// (#154). Matches share SAME_SECOND unless a test is about created_at order.
const SAME_SECOND = '2026-01-01 12:00:00';

async function linked(names: Four, sets: [number, number], createdAt = SAME_SECOND): Promise<number> {
  for (const name of names) {
    if (!ids[name]) ids[name] = (await findOrCreatePlayer(db, name)).id;
  }
  const matchId = await insertMatch(db, names, sets, ids[names[0]], createdAt);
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
  return matchId;
}

beforeAll(async () => {
  db = await freshDb();
  // A registered user (with email and password) to check they never leak.
  const res = await db.execute({
    sql: `INSERT INTO users (username, username_key, email, password) VALUES ('Reg', 'reg', 'reg@test.com', 'secret-hash')`,
    args: [],
  });
  ids.Reg = Number(res.lastInsertRowid);
  ids.Lonely = (await findOrCreatePlayer(db, 'Lonely')).id;

  // Reg with Pat: win, loss. Reg with Quin: win, win, draw. Reg with Ray: win.
  await linked(['Reg', 'Pat', 'Opp1', 'Opp2'], [2, 0]);
  await linked(['Opp1', 'Opp2', 'Reg', 'Pat'], [2, 1]);
  await linked(['Reg', 'Quin', 'Opp1', 'Opp2'], [2, 1]);
  await linked(['Opp3', 'Opp4', 'Reg', 'Quin'], [0, 3]);
  await linked(['Quin', 'Reg', 'Opp3', 'Opp4'], [1, 1]);
  await linked(['Ray', 'Reg', 'Opp3', 'Opp4'], [1, 0]);
});

describe('parsePlayerId', () => {
  it('accepts whole numbers, including negative ones', () => {
    expect(parsePlayerId('7')).toBe(7);
    expect(parsePlayerId('-3')).toBe(-3);
  });

  it.each(['', 'abc', '0', '-0', '01', '1.5', '+1', '1e3', ' 1', '99999999999999999999'])(
    'rejects %j',
    (raw) => {
      expect(parsePlayerId(raw)).toBeNull();
    }
  );
});

describe('getPlayerProfile', () => {
  it('returns null for an unknown id', async () => {
    expect(await getPlayerProfile(db, 999999)).toBeNull();
  });

  it('returns null for zero, fractional and negative (legacy) ids', async () => {
    // Add a legacy match here so the test does not rely on others' data.
    await insertMatch(db, ['NegOnly', 'NegTwo', 'NegThree', 'NegFour'], [1, 0], ids.Reg, SAME_SECOND);
    const board = await computeLeaderboard(db);
    const legacy = board.find((e) => e.player_name === 'NegOnly');
    expect(legacy?.user_id).toBeLessThan(0);
    expect(await getPlayerProfile(db, legacy!.user_id)).toBeNull();
    expect(await getPlayerProfile(db, -1)).toBeNull();
    expect(await getPlayerProfile(db, 0)).toBeNull();
    expect(await getPlayerProfile(db, 1.5)).toBeNull();
  });

  it('gives a player with no matches a zero record', async () => {
    const profile = await getPlayerProfile(db, ids.Lonely);
    expect(profile).toEqual({
      player: { id: ids.Lonely, username: 'Lonely', is_guest: true },
      stats: {
        user_id: ids.Lonely,
        player_name: 'Lonely',
        matches_played: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        sets_for: 0,
        sets_against: 0,
        set_difference: 0,
        win_percentage: 0,
        points: 0,
      },
      recent_matches: [],
      most_frequent_partner: null,
      partners: [],
    });
  });

  it('matches the leaderboard entry for every user on it', async () => {
    const board = await computeLeaderboard(db);
    const users = board.filter((e) => e.user_id > 0);
    expect(users.length).toBeGreaterThan(5);
    for (const entry of users) {
      const profile = await getPlayerProfile(db, entry.user_id);
      expect(profile?.stats).toEqual(entry);
      expect(profile?.player.username).toBe(entry.player_name);
    }
  });

  it('lists recent matches newest first with the result for the player', async () => {
    const profile = await getPlayerProfile(db, ids.Reg);
    expect(profile?.player).toEqual({ id: ids.Reg, username: 'Reg', is_guest: false });
    const recent = profile!.recent_matches;
    expect(recent).toHaveLength(6);
    expect(recent.map((m) => m.result)).toEqual(['win', 'draw', 'win', 'win', 'loss', 'win']);
    expect(recent.map((m) => m.partner?.username)).toEqual(['Ray', 'Quin', 'Quin', 'Quin', 'Pat', 'Pat']);
    expect(recent[4]).toMatchObject({
      team: 2,
      team1_player1: 'Opp1',
      team2_player2: 'Pat',
      team1_sets: 2,
      team2_sets: 1,
      result: 'loss',
      partner: { user_id: ids.Pat, username: 'Pat' },
    });
    expect(typeof recent[0].created_at).toBe('string');
    // Ids descend because all matches share a created_at second here.
    expect(new Set(recent.map((m) => m.created_at))).toEqual(new Set([SAME_SECOND]));
    const matchIds = recent.map((m) => m.match_id);
    expect(matchIds).toEqual([...matchIds].sort((a, b) => b - a));
  });

  it('gives the record and win rate with each partner, most matches first', async () => {
    const profile = await getPlayerProfile(db, ids.Reg);
    expect(profile?.partners).toEqual([
      { user_id: ids.Quin, username: 'Quin', matches_played: 3, wins: 2, draws: 1, losses: 0, win_percentage: (2 / 3) * 100 },
      { user_id: ids.Pat, username: 'Pat', matches_played: 2, wins: 1, draws: 0, losses: 1, win_percentage: 50 },
      { user_id: ids.Ray, username: 'Ray', matches_played: 1, wins: 1, draws: 0, losses: 0, win_percentage: 100 },
    ]);
    expect(profile?.most_frequent_partner).toEqual(profile?.partners[0]);
  });

  it('breaks a tie for most frequent partner by wins, then name', async () => {
    // Opp1 played with Opp2 three times: lost twice and won once.
    const opp1 = await getPlayerProfile(db, ids.Opp1);
    expect(opp1?.most_frequent_partner).toMatchObject({ username: 'Opp2', matches_played: 3, wins: 1 });

    // Tie on matches: TieB has more wins than TieA. Tie on wins too: name.
    await linked(['Tie', 'TieA', 'TieX1', 'TieX2'], [0, 1]);
    await linked(['Tie', 'TieB', 'TieX1', 'TieX2'], [1, 0]);
    await linked(['Tie', 'TieC', 'TieX1', 'TieX2'], [1, 0]);
    const tie = await getPlayerProfile(db, ids.Tie);
    expect(tie?.partners.map((p) => p.username)).toEqual(['TieB', 'TieC', 'TieA']);
    expect(tie?.most_frequent_partner?.username).toBe('TieB');
  });

  it('keeps only the most recent matches', async () => {
    for (let i = 0; i < PROFILE_RECENT_MATCHES + 2; i++) {
      await linked(['Busy', 'BusyMate', 'BusyX1', 'BusyX2'], [1, 0]);
    }
    const profile = await getPlayerProfile(db, ids.Busy);
    expect(profile?.recent_matches).toHaveLength(PROFILE_RECENT_MATCHES);
    expect(profile?.stats.matches_played).toBe(PROFILE_RECENT_MATCHES + 2);
    expect(profile?.partners[0]).toMatchObject({ username: 'BusyMate', matches_played: PROFILE_RECENT_MATCHES + 2 });
  });

  it('has no partner for a backfilled match that named the player twice', async () => {
    await insertMatch(db, ['Twice', 'Twice', 'TwiceX1', 'TwiceX2'], [2, 0], ids.Reg, SAME_SECOND);
    await backfillMatchPlayers(db);
    const board = await computeLeaderboard(db);
    const twice = board.find((e) => e.player_name === 'Twice');
    const profile = await getPlayerProfile(db, twice!.user_id);
    expect(profile?.stats).toEqual(twice);
    expect(profile?.recent_matches).toHaveLength(1);
    expect(profile?.recent_matches[0]).toMatchObject({ result: 'win', partner: null });
    expect(profile?.partners).toEqual([]);
    expect(profile?.most_frequent_partner).toBeNull();
  });

  it('never returns an email or password', async () => {
    const json = JSON.stringify(await getPlayerProfile(db, ids.Reg));
    expect(json).not.toMatch(/email|password|reg@test\.com|secret-hash/);
  });
});

describe('getPlayerProfile with unlinked legacy matches (#86)', () => {
  // Every legacy match here names "X" or "Y", which the player name rules
  // reject (shorter than 2 characters), so the backfill leaves it unlinked
  // and the leaderboard counts it through the legacy fallback.
  beforeAll(async () => {
    await linked(['Lea', 'Mo', 'LeaX1', 'LeaX2'], [2, 0]);
  });

  async function expectConsistent(userId: number) {
    const entry = (await computeLeaderboard(db)).find((e) => e.user_id === userId);
    const profile = await getPlayerProfile(db, userId);
    expect(profile?.stats).toEqual(entry);
    expect(profile?.recent_matches).toHaveLength(Math.min(entry!.matches_played, PROFILE_RECENT_MATCHES));
    // With no more matches than the profile lists, the results add up too.
    if (entry!.matches_played > PROFILE_RECENT_MATCHES) return profile!;
    const results = profile!.recent_matches.map((m) => m.result);
    expect(results.filter((r) => r === 'win')).toHaveLength(entry!.wins);
    expect(results.filter((r) => r === 'draw')).toHaveLength(entry!.draws);
    expect(results.filter((r) => r === 'loss')).toHaveLength(entry!.losses);
    return profile!;
  }

  it('lists an unlinked match and counts its partner by name key', async () => {
    const legacyId = await insertMatch(db, ['  LEA', 'mo ', 'X', 'Y'], [0, 2], ids.Reg, SAME_SECOND);
    expect(await backfillMatchPlayers(db)).toBe(0);
    const profile = await expectConsistent(ids.Lea);
    expect(profile.stats.matches_played).toBe(2);
    expect(profile.recent_matches[0]).toEqual({
      match_id: legacyId,
      created_at: expect.any(String),
      team: 1,
      team1_player1: '  LEA',
      team1_player2: 'mo ',
      team2_player1: 'X',
      team2_player2: 'Y',
      team1_sets: 0,
      team2_sets: 2,
      result: 'loss',
      partner: { user_id: ids.Mo, username: 'Mo' },
    });
    expect(profile.partners).toEqual([
      { user_id: ids.Mo, username: 'Mo', matches_played: 2, wins: 1, draws: 0, losses: 1, win_percentage: 50 },
    ]);
    // The partner's profile agrees too.
    const mo = await expectConsistent(ids.Mo);
    expect(mo.partners).toEqual([
      { user_id: ids.Lea, username: 'Lea', matches_played: 2, wins: 1, draws: 0, losses: 1, win_percentage: 50 },
    ]);
  });

  it('gives a partner without a user the legacy name and its leaderboard id', async () => {
    await insertMatch(db, ['X', 'Y', 'Nobody Here', 'lea'], [1, 1], ids.Reg, SAME_SECOND);
    const profile = await expectConsistent(ids.Lea);
    const nobody = (await computeLeaderboard(db)).find((e) => e.player_name === 'Nobody Here');
    expect(nobody?.user_id).toBeLessThan(0);
    expect(profile.recent_matches[0]).toMatchObject({
      team: 2,
      result: 'draw',
      partner: { user_id: nobody!.user_id, username: 'Nobody Here' },
    });
    expect(profile.partners).toContainEqual({
      user_id: nobody!.user_id,
      username: 'Nobody Here',
      matches_played: 1,
      wins: 0,
      draws: 1,
      losses: 0,
      win_percentage: 0,
    });
  });

  it('counts a repeated name once, on the first slot\'s team, with no partner', async () => {
    await insertMatch(db, ['Lea', 'LEA', 'X', 'Y'], [3, 0], ids.Reg, SAME_SECOND);
    let profile = await expectConsistent(ids.Lea);
    expect(profile.recent_matches[0]).toMatchObject({ team: 1, result: 'win', partner: null });

    // On both teams, the player counts for team 1 with the team 1 partner.
    await insertMatch(db, ['Mo', 'Lea', 'X', 'lea'], [0, 1], ids.Reg, SAME_SECOND);
    profile = await expectConsistent(ids.Lea);
    expect(profile.recent_matches[0]).toMatchObject({
      team: 1,
      result: 'loss',
      partner: { user_id: ids.Mo, username: 'Mo' },
    });
  });

  it('leaves legacy matches to the lowest id when users share a name key', async () => {
    const res = await db.execute(`INSERT INTO users (username, username_key, email, password) VALUES ('lea', 'lea', 'lea@test.com', 'x')`);
    const later = Number(res.lastInsertRowid);
    expect((await computeLeaderboard(db)).find((e) => e.user_id === later)).toBeUndefined();
    const profile = await getPlayerProfile(db, later);
    expect(profile?.stats.matches_played).toBe(0);
    expect(profile?.recent_matches).toEqual([]);
    expect(profile?.partners).toEqual([]);
    await expectConsistent(ids.Lea);
  });

  it('agrees with the leaderboard for every user', async () => {
    const users = (await computeLeaderboard(db)).filter((e) => e.user_id > 0);
    for (const entry of users) await expectConsistent(entry.user_id);
  });
});

describe('getPlayerProfile match order by created_at (#154)', () => {
  it('lists linked and unlinked legacy matches newest first, whatever their ids', async () => {
    // Ids rise in insertion order, created_at does not: the newest match is
    // the unlinked legacy one ("X" and "Y" keep it unlinked), inserted last.
    const middle = await linked(['Clock', 'Tock', 'ClockX1', 'ClockX2'], [2, 0], '2026-02-02 08:00:00');
    const oldest = await linked(['Clock', 'Tock', 'ClockX1', 'ClockX2'], [0, 2], '2026-01-01 08:00:00');
    const newest = await insertMatch(db, ['Clock', 'Tock', 'X', 'Y'], [1, 1], ids.Reg, '2026-03-03 08:00:00');
    expect(await backfillMatchPlayers(db)).toBe(0);

    const profile = await getPlayerProfile(db, ids.Clock);
    expect(profile?.recent_matches.map((m) => [m.match_id, m.created_at, m.result])).toEqual([
      [newest, '2026-03-03 08:00:00', 'draw'],
      [middle, '2026-02-02 08:00:00', 'win'],
      [oldest, '2026-01-01 08:00:00', 'loss'],
    ]);
    expect(profile?.partners).toEqual([
      { user_id: ids.Tock, username: 'Tock', matches_played: 3, wins: 1, draws: 1, losses: 1, win_percentage: (1 / 3) * 100 },
    ]);
  });

  it('puts the higher id first within one created_at second', async () => {
    const first = await linked(['Tick', 'TickMate', 'TickX1', 'TickX2'], [2, 0]);
    const second = await insertMatch(db, ['Tick', 'TickMate', 'X', 'Y'], [0, 2], ids.Reg, SAME_SECOND);
    const profile = await getPlayerProfile(db, ids.Tick);
    expect(profile?.recent_matches.map((m) => m.match_id)).toEqual([second, first]);
  });
});
