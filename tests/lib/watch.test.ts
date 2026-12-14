import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Client } from '@libsql/client';
import { freshDb } from '../helpers';
import { recordMatch } from '@/lib/matches';
import { legacyNameKey } from '@/lib/players';
import {
  getWatchPlayers,
  getWatchSummary,
  leaderboardRanks,
  watchName,
  WATCH_NAME_LENGTH,
  WATCH_PLAYERS,
  type LeaderboardEntry,
} from '@/lib/stats';

let db: Client;

beforeAll(async () => {
  db = await freshDb();
});

beforeEach(async () => {
  await db.batch(['DELETE FROM match_players', 'DELETE FROM matches', 'DELETE FROM users'], 'write');
});

let emailSeq = 0;
async function addUser(name: string, isGuest = 0): Promise<number> {
  const res = await db.execute({
    sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, 'hash', ?)`,
    args: [name, legacyNameKey(name), `u${emailSeq++}@test.com`, isGuest],
  });
  return Number(res.lastInsertRowid);
}

async function play(
  [a, b, c, d]: [number, number, number, number],
  [s1, s2]: [number, number],
  createdBy = a
): Promise<void> {
  await recordMatch(
    db,
    {
      team1_player1: { userId: a },
      team1_player2: { userId: b },
      team2_player1: { userId: c },
      team2_player2: { userId: d },
      team1Sets: s1,
      team2Sets: s2,
    },
    createdBy
  );
}

function entry(points: number, setDiff: number, setsFor: number, name: string): LeaderboardEntry {
  return {
    user_id: 0,
    player_name: name,
    matches_played: 1,
    wins: 0,
    draws: 0,
    losses: 0,
    sets_for: setsFor,
    sets_against: setsFor - setDiff,
    set_difference: setDiff,
    win_percentage: 0,
    points,
  };
}

describe('watchName', () => {
  it('keeps names up to the limit and cuts longer ones with an ellipsis', () => {
    expect(watchName('Alex')).toBe('Alex');
    const exact = 'a'.repeat(WATCH_NAME_LENGTH);
    expect(watchName(exact)).toBe(exact);
    expect(watchName('b'.repeat(WATCH_NAME_LENGTH + 1))).toBe(`${'b'.repeat(WATCH_NAME_LENGTH - 1)}…`);
  });

  it('counts code points, so it never splits a surrogate pair', () => {
    const emoji = '😀'.repeat(WATCH_NAME_LENGTH + 5);
    const cut = watchName(emoji);
    expect([...cut]).toHaveLength(WATCH_NAME_LENGTH);
    expect(cut).toBe(`${'😀'.repeat(WATCH_NAME_LENGTH - 1)}…`);
  });
});

describe('leaderboardRanks', () => {
  it('gives level entries one rank and skips the shared places', () => {
    expect(
      leaderboardRanks([
        entry(6, 3, 4, 'A'),
        entry(3, 1, 2, 'B'),
        entry(3, 1, 2, 'C'),
        entry(3, 0, 2, 'D'),
        entry(1, 0, 1, 'E'),
        entry(1, 0, 1, 'F'),
      ])
    ).toEqual([1, 2, 2, 4, 5, 5]);
  });

  it('does not share a rank when only points are level', () => {
    expect(leaderboardRanks([entry(3, 2, 2, 'A'), entry(3, 2, 3, 'B'), entry(3, 1, 3, 'C')])).toEqual([1, 2, 3]);
  });

  it('handles an empty leaderboard', () => {
    expect(leaderboardRanks([])).toEqual([]);
  });
});

describe('getWatchSummary', () => {
  it('returns zeros, a null rank and an empty top list for a user with no matches on an empty board', async () => {
    const me = await addUser('Alex');
    expect(await getWatchSummary(db, me)).toEqual({
      me: { rank: null, played: 0, wins: 0, draws: 0, losses: 0, points: 0 },
      top: [],
    });
  });

  it('returns a null rank for a user with no matches while others are ranked', async () => {
    const [a, b, c, d, me] = [await addUser('A1'), await addUser('B1'), await addUser('C1'), await addUser('D1'), await addUser('Me')];
    await play([a, b, c, d], [2, 0]);
    const summary = await getWatchSummary(db, me);
    expect(summary.me).toEqual({ rank: null, played: 0, wins: 0, draws: 0, losses: 0, points: 0 });
    expect(summary.top.map((t) => t.name)).toEqual(['A1', 'B1', 'C1', 'D1']);
  });

  it('ranks the caller and shares ranks on ties', async () => {
    const [alex, bob, cara, dana] = [await addUser('Alex'), await addUser('Bob'), await addUser('Cara'), await addUser('Dana')];
    await play([alex, bob, cara, dana], [2, 1]);
    await play([alex, cara, bob, dana], [1, 1]);

    // Alex: W + D = 4 pts, +1. Bob: W + D = 4 pts, +1. Cara: L + D = 1, -1. Dana: L + D = 1, -1.
    expect(await getWatchSummary(db, bob)).toEqual({
      me: { rank: 1, played: 2, wins: 1, draws: 1, losses: 0, points: 4 },
      top: [
        { rank: 1, name: 'Alex', points: 4 },
        { rank: 1, name: 'Bob', points: 4 },
        { rank: 3, name: 'Cara', points: 1 },
        { rank: 3, name: 'Dana', points: 1 },
      ],
    });
    const dSummary = await getWatchSummary(db, dana);
    expect(dSummary.me).toEqual({ rank: 3, played: 2, wins: 0, draws: 1, losses: 1, points: 1 });
  });

  it('lists only the top 10 and still ranks a caller below them', async () => {
    const ids: number[] = [];
    for (let i = 0; i < 16; i++) ids.push(await addUser(`P${String(i).padStart(2, '0')}`));
    // Four groups of four, each with a different score, so the board has 16 entries.
    for (let g = 0; g < 4; g++) {
      const [a, b, c, d] = ids.slice(g * 4, g * 4 + 4);
      for (let k = 0; k <= g; k++) await play([a, b, c, d], [2, 0]);
    }
    const leader = ids[12];
    const summary = await getWatchSummary(db, ids[7]);
    expect(summary.top).toHaveLength(10);
    // Winners rank 1, 3, 5, 7 in pairs; losers of group 0 share 9, of group 1 share 11.
    expect(summary.me.rank).toBe(11);
    expect(summary.me.played).toBe(2);
    expect((await getWatchSummary(db, leader)).me.rank).toBe(1);
    expect((await getWatchSummary(db, ids[15])).me.rank).toBe(15);
  });

  it('stays under 2 KB with 40-character names that are multibyte or need escaping', async () => {
    const names = [
      '😀'.repeat(40),
      '"'.repeat(40),
      '\\'.repeat(40),
      'é'.repeat(40),
      '中'.repeat(40),
      '𝔸'.repeat(40),
      'x'.repeat(40),
      '"😀'.repeat(20),
      'ß'.repeat(40),
      '🎾'.repeat(40),
      '\\😀'.repeat(20),
      'ÿ'.repeat(40),
    ];
    const ids: number[] = [];
    for (const n of names) ids.push(await addUser(n));
    for (let i = 0; i + 3 < ids.length; i += 4) {
      await play([ids[i], ids[i + 1], ids[i + 2], ids[i + 3]], [20, 0]);
      await play([ids[i], ids[i + 1], ids[i + 2], ids[i + 3]], [0, 20]);
      await play([ids[i], ids[i + 1], ids[i + 2], ids[i + 3]], [19, 0]);
    }
    const summary = await getWatchSummary(db, ids[0]);
    expect(summary.top).toHaveLength(10);
    const bytes = Buffer.byteLength(JSON.stringify(summary), 'utf8');
    expect(bytes).toBeLessThan(2048);
    for (const t of summary.top) expect([...t.name].length).toBeLessThanOrEqual(WATCH_NAME_LENGTH);
  });
});

describe('getWatchPlayers', () => {
  it('lists other users by name when nobody has played, without the caller', async () => {
    const me = await addUser('Mia');
    await addUser('zed');
    await addUser('Bob');
    await addUser('Guesty', 1);
    expect(await getWatchPlayers(db, me)).toEqual([
      { id: expect.any(Number), name: 'Bob' },
      { id: expect.any(Number), name: 'Guesty' },
      { id: expect.any(Number), name: 'zed' },
    ]);
  });

  it("leaves out other accounts' guests, keeping the caller's own (#155)", async () => {
    const me = await addUser('Mia');
    const other = await addUser('Ola');
    const [p1, p2] = [await addUser('Pia'), await addUser('Quy')];
    // Ola plays a lot with her own "Guest 1"; Mia once with hers.
    for (let i = 0; i < 3; i++) {
      await recordMatch(
        db,
        {
          team1_player1: { userId: other },
          team1_player2: 'Guest 1',
          team2_player1: { userId: p1 },
          team2_player2: { userId: p2 },
          team1Sets: 2,
          team2Sets: 0,
        },
        other
      );
    }
    const mine = await recordMatch(
      db,
      {
        team1_player1: { userId: me },
        team1_player2: 'Guest 1',
        team2_player1: { userId: p1 },
        team2_player2: { userId: p2 },
        team1Sets: 2,
        team2Sets: 0,
      },
      me
    );
    const list = await getWatchPlayers(db, me);
    const guests = list.filter((p) => p.name === 'Guest 1');
    expect(guests).toEqual([{ id: mine.players[1].id, name: 'Guest 1' }]);
    // Pia and Quy played more matches than Mia's guest; Ola never played with Mia.
    expect(list.map((p) => p.name)).toEqual(['Pia', 'Quy', 'Guest 1', 'Ola']);
  });

  it('returns an empty list when the caller is the only user', async () => {
    const me = await addUser('Solo');
    expect(await getWatchPlayers(db, me)).toEqual([]);
  });

  it('puts frequent partners and opponents first, then the most active players', async () => {
    const me = await addUser('Me');
    const [partner, opp1, opp2] = [await addUser('Partner'), await addUser('Opp One'), await addUser('Opp Two')];
    const [busy1, busy2, busy3, busy4] = [await addUser('Busy1'), await addUser('Busy2'), await addUser('Busy3'), await addUser('Busy4')];
    const idle = await addUser('Aaron');

    await play([me, partner, opp1, opp2], [2, 0]);
    await play([me, partner, opp1, opp2], [2, 1]);
    await play([me, opp2, opp1, busy1], [0, 2]);
    // Opp Two plays once more without the caller, which breaks the tie with Opp One.
    await play([opp2, busy1, busy2, busy3], [1, 1], opp2);
    // Busy players play a lot without the caller.
    for (let i = 0; i < 5; i++) await play([busy1, busy2, busy3, busy4], [1, 0], busy1);

    const players = await getWatchPlayers(db, me);
    // [matches with the caller, matches played]
    expect(players.map((p) => p.name)).toEqual([
      'Opp Two', // [3, 4]
      'Opp One', // [3, 3]
      'Partner', // [2, 2]: shared matches beat activity
      'Busy1', // [1, 7]
      'Busy2', // [0, 6], level with Busy3: by name
      'Busy3', // [0, 6]
      'Busy4', // [0, 5]
      'Aaron', // [0, 0]
    ]);
    expect(players.find((p) => p.id === me)).toBeUndefined();
    expect(players.find((p) => p.name === 'Aaron')?.id).toBe(idle);
    expect(players[0]).toEqual({ id: opp2, name: 'Opp Two' });
  });

  it('returns at most 20 players', async () => {
    const me = await addUser('Me');
    const others: number[] = [];
    for (let i = 0; i < 27; i++) others.push(await addUser(`Player ${String(i).padStart(2, '0')}`));
    await play([me, others[26], others[25], others[24]], [1, 0]);
    const players = await getWatchPlayers(db, me);
    expect(players).toHaveLength(WATCH_PLAYERS);
    expect(players.slice(0, 3).map((p) => p.id)).toEqual([others[24], others[25], others[26]]);
    expect(players.slice(3).map((p) => p.name)).toEqual(
      Array.from({ length: 17 }, (_, i) => `Player ${String(i).padStart(2, '0')}`)
    );
  });

  it('shortens long names', async () => {
    const me = await addUser('Me');
    await addUser('L'.repeat(40));
    expect(await getWatchPlayers(db, me)).toEqual([{ id: expect.any(Number), name: `${'L'.repeat(19)}…` }]);
  });
});
