import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Client } from '@libsql/client';
import { freshDb } from '../helpers';
import {
  listRecentMatches,
  MatchInputError,
  recordMatch,
  validateMatchInput,
  type MatchInput,
} from '../../lib/matches';

let db: Client;
const ids: Record<string, number> = {};

async function addUser(name: string): Promise<number> {
  const res = await db.execute({
    sql: `INSERT INTO users (username, email, password, is_guest) VALUES (?, ?, 'hash', 0)`,
    args: [name, `${name.toLowerCase()}@test.com`],
  });
  return Number(res.lastInsertRowid);
}

async function count(table: 'matches' | 'match_players' | 'users'): Promise<number> {
  const { rows } = await db.execute(`SELECT COUNT(*) AS n FROM ${table}`);
  return Number(rows[0].n);
}

beforeAll(async () => {
  db = await freshDb();
  for (const name of ['Alex', 'Bob', 'Cara', 'Dana']) ids[name] = await addUser(name);
});

beforeEach(async () => {
  await db.batch(['DELETE FROM match_players', 'DELETE FROM matches'], 'write');
});

const validBody = {
  team1_player1: 'Alex',
  team1_player2: 'Bob',
  team2_player1: 'Cara',
  team2_player2: 'Dana',
  team1_sets: 2,
  team2_sets: 1,
};

function input(overrides: Partial<MatchInput> = {}): MatchInput {
  return {
    team1_player1: { userId: ids.Alex },
    team1_player2: { userId: ids.Bob },
    team2_player1: { userId: ids.Cara },
    team2_player2: { userId: ids.Dana },
    team1Sets: 2,
    team2Sets: 1,
    ...overrides,
  };
}

describe('validateMatchInput', () => {
  it('accepts a valid body and converts sets to numbers', () => {
    const result = validateMatchInput({ ...validBody, team1_sets: '3', team2_sets: 0 });
    expect(result).toEqual({
      ok: true,
      input: {
        team1_player1: 'Alex',
        team1_player2: 'Bob',
        team2_player1: 'Cara',
        team2_player2: 'Dana',
        team1Sets: 3,
        team2Sets: 0,
      },
    });
  });

  it('accepts the 0 and 20 set bounds', () => {
    expect(validateMatchInput({ ...validBody, team1_sets: 0, team2_sets: 20 }).ok).toBe(true);
  });

  it.each(['team1_player1', 'team1_player2', 'team2_player1', 'team2_player2'])(
    'requires %s',
    (key) => {
      expect(validateMatchInput({ ...validBody, [key]: null })).toEqual({
        ok: false,
        error: 'All four players are required',
      });
    }
  );

  it.each([null, 'text', 42])('treats a non-object body (%s) as missing players', (body) => {
    expect(validateMatchInput(body)).toEqual({ ok: false, error: 'All four players are required' });
  });

  it.each(['team1_sets', 'team2_sets'])('requires %s', (key) => {
    const body: Record<string, unknown> = { ...validBody };
    delete body[key];
    expect(validateMatchInput(body)).toEqual({ ok: false, error: 'Sets are required' });
  });

  it.each([
    ['abc', 1],
    [1, 'abc'],
    [Infinity, 1],
  ])('rejects non-numeric sets %s / %s', (team1_sets, team2_sets) => {
    expect(validateMatchInput({ ...validBody, team1_sets, team2_sets })).toEqual({
      ok: false,
      error: 'Sets must be valid numbers',
    });
  });

  it.each([
    [-1, 0],
    [0, -1],
    [1.5, 0],
    [0, 2.5],
  ])('rejects negative or fractional sets %s / %s', (team1_sets, team2_sets) => {
    expect(validateMatchInput({ ...validBody, team1_sets, team2_sets })).toEqual({
      ok: false,
      error: 'Sets must be non-negative integers',
    });
  });

  it.each([
    [21, 0],
    [0, 21],
  ])('rejects more than 20 sets %s / %s', (team1_sets, team2_sets) => {
    expect(validateMatchInput({ ...validBody, team1_sets, team2_sets })).toEqual({
      ok: false,
      error: 'Sets must be at most 20',
    });
  });
});

describe('recordMatch', () => {
  it('writes the match and its four player links', async () => {
    const result = await recordMatch(db, input(), ids.Alex);
    expect(result.players).toEqual([
      { id: ids.Alex, username: 'Alex' },
      { id: ids.Bob, username: 'Bob' },
      { id: ids.Cara, username: 'Cara' },
      { id: ids.Dana, username: 'Dana' },
    ]);

    const match = await db.execute({
      sql: 'SELECT * FROM matches WHERE id = ?',
      args: [result.matchId],
    });
    expect(match.rows[0]).toMatchObject({
      team1_player1: 'Alex',
      team1_player2: 'Bob',
      team2_player1: 'Cara',
      team2_player2: 'Dana',
      team1_sets: 2,
      team2_sets: 1,
      created_by: ids.Alex,
    });

    const links = await db.execute({
      sql: 'SELECT user_id, team, position FROM match_players WHERE match_id = ? ORDER BY team, position',
      args: [result.matchId],
    });
    expect(links.rows.map((r) => [r.user_id, r.team, r.position])).toEqual([
      [ids.Alex, 1, 1],
      [ids.Bob, 1, 2],
      [ids.Cara, 2, 1],
      [ids.Dana, 2, 2],
    ]);
  });

  it('records several matches in parallel, each with its own four links', async () => {
    const results = await Promise.all(
      [2, 3, 4, 5, 6].map((sets) => recordMatch(db, input({ team1Sets: sets }), ids.Alex))
    );
    expect(new Set(results.map((r) => r.matchId)).size).toBe(5);
    for (const { matchId } of results) {
      const links = await db.execute({
        sql: 'SELECT COUNT(*) AS n FROM match_players WHERE match_id = ?',
        args: [matchId],
      });
      expect(Number(links.rows[0].n)).toBe(4);
    }
    const sets = await db.execute('SELECT id, team1_sets FROM matches ORDER BY id');
    expect(sets.rows.map((r) => [r.id, r.team1_sets])).toEqual(
      results.map((r, i) => [r.matchId, i + 2])
    );
    expect(await count('match_players')).toBe(20);
  });

  it('creates a guest for an unknown player name', async () => {
    const result = await recordMatch(db, input({ team2_player2: 'Newcomer' }), ids.Alex);
    const guest = await db.execute(`SELECT id, is_guest FROM users WHERE username = 'Newcomer'`);
    expect(Number(guest.rows[0].is_guest)).toBe(1);
    expect(result.players[3]).toEqual({ id: Number(guest.rows[0].id), username: 'Newcomer' });
  });

  it('rejects the same person twice, by id or by name', async () => {
    await expect(
      recordMatch(db, input({ team1_player2: 'ALEX' }), ids.Alex)
    ).rejects.toThrow(new MatchInputError('All four players must be different people'));
    expect(await count('matches')).toBe(0);
  });

  it('rejects the same new guest name in two slots without creating it', async () => {
    const users = await count('users');
    for (const [a, b] of [
      ['Zed', 'Zed'],
      ['Zed', '  zED '],
      [{ username: 'Zed' }, 'zed'],
    ] as const) {
      const err = await recordMatch(
        db,
        input({ team2_player1: a, team2_player2: b }),
        ids.Alex
      ).catch((e) => e);
      expect(err).toBeInstanceOf(MatchInputError);
      expect(err.message).toBe('All four players must be different people');
    }
    expect(await count('users')).toBe(users);
    expect(await count('matches')).toBe(0);
  });

  it('creates no guest when another slot fails to resolve', async () => {
    const users = await count('users');
    const err = await recordMatch(
      db,
      input({ team2_player1: 'Orphan Guest', team2_player2: 'X' }),
      ids.Alex
    ).catch((e) => e);
    expect(err).toBeInstanceOf(MatchInputError);
    expect(err.message).toBe('Player name must be at least 2 characters');
    // A guest created for another slot could still be written after the
    // rejection (e.g. a bcrypt hash finishing in the background), so keep
    // checking for a while instead of counting once.
    const deadline = Date.now() + 1000;
    while (Date.now() < deadline) {
      expect(await count('users')).toBe(users);
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(await count('users')).toBe(users);
  });

  it('creates new guests for two new names and returns them in slot order', async () => {
    const result = await recordMatch(
      db,
      input({ team1_player2: ' Two   Words ', team2_player1: { username: 'Second New' } }),
      ids.Alex
    );
    const first = await db.execute(`SELECT id FROM users WHERE username = 'Two Words'`);
    const second = await db.execute(`SELECT id FROM users WHERE username = 'Second New'`);
    expect(result.players).toEqual([
      { id: ids.Alex, username: 'Alex' },
      { id: Number(first.rows[0].id), username: 'Two Words' },
      { id: Number(second.rows[0].id), username: 'Second New' },
      { id: ids.Dana, username: 'Dana' },
    ]);
    const match = await db.execute({
      sql: 'SELECT team1_player2, team2_player1 FROM matches WHERE id = ?',
      args: [result.matchId],
    });
    expect(match.rows[0]).toMatchObject({ team1_player2: 'Two Words', team2_player1: 'Second New' });
  });

  it('creates one guest when parallel recordings use the same new name', async () => {
    const results = await Promise.all(
      [1, 2, 3].map((sets) =>
        recordMatch(db, input({ team2_player2: 'Shared Newbie', team1Sets: sets }), ids.Alex)
      )
    );
    const guests = await db.execute(`SELECT id FROM users WHERE username = 'Shared Newbie'`);
    expect(guests.rows).toHaveLength(1);
    const guestId = Number(guests.rows[0].id);
    for (const r of results) {
      expect(r.players[3]).toEqual({ id: guestId, username: 'Shared Newbie' });
    }
    expect(await count('match_players')).toBe(12);
  });

  it('turns a player resolution error into a MatchInputError', async () => {
    const err = await recordMatch(db, input({ team2_player1: 'X' }), ids.Alex).catch((e) => e);
    expect(err).toBeInstanceOf(MatchInputError);
    expect(err.message).toBe('Player name must be at least 2 characters');
  });

  it('uses a generic message when player resolution throws a non-Error', async () => {
    const failing = { execute: () => Promise.reject('boom') } as unknown as Client;
    const err = await recordMatch(failing, input(), ids.Alex).catch((e) => e);
    expect(err).toBeInstanceOf(MatchInputError);
    expect(err.message).toBe('Invalid player');
  });

  describe('when a player link cannot be written', () => {
    beforeEach(async () => {
      await db.execute(`
        CREATE TRIGGER fail_last_link BEFORE INSERT ON match_players
        WHEN NEW.team = 2 AND NEW.position = 2
        BEGIN SELECT RAISE(ABORT, 'link failed'); END
      `);
    });

    afterEach(async () => {
      await db.execute('DROP TRIGGER IF EXISTS fail_last_link');
    });

    it('leaves no matches row and no links behind', async () => {
      const err = await recordMatch(db, input(), ids.Alex).catch((e) => e);
      expect(err).toBeInstanceOf(Error);
      expect(err).not.toBeInstanceOf(MatchInputError);
      expect(await count('matches')).toBe(0);
      expect(await count('match_players')).toBe(0);
    });

    it('leaves no new guest behind', async () => {
      const users = await count('users');
      const err = await recordMatch(
        db,
        input({ team1_player2: 'Failed Guest', team2_player2: 'Other Failed' }),
        ids.Alex
      ).catch((e) => e);
      expect(err).toBeInstanceOf(Error);
      expect(err).not.toBeInstanceOf(MatchInputError);
      expect(await count('users')).toBe(users);
      expect(await count('matches')).toBe(0);
    });
  });
});

describe('listRecentMatches', () => {
  it('returns matches newest first with the recorder username', async () => {
    await db.batch(
      [
        {
          sql: `INSERT INTO matches (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by, created_at)
                VALUES ('Alex', 'Bob', 'Cara', 'Dana', 2, 0, ?, '2026-01-01 10:00:00')`,
          args: [ids.Bob],
        },
        {
          sql: `INSERT INTO matches (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by, created_at)
                VALUES ('Alex', 'Cara', 'Bob', 'Dana', 1, 2, ?, '2026-02-01 10:00:00')`,
          args: [ids.Cara],
        },
      ],
      'write'
    );
    const rows = await listRecentMatches(db);
    expect(rows.map((r) => [r.team1_sets, r.recorded_by])).toEqual([
      [1, 'Cara'],
      [2, 'Bob'],
    ]);
  });

  it('returns at most 50 matches', async () => {
    await db.batch(
      Array.from({ length: 55 }, () => ({
        sql: `INSERT INTO matches (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by)
              VALUES ('Alex', 'Bob', 'Cara', 'Dana', 1, 0, ?)`,
        args: [ids.Alex],
      })),
      'write'
    );
    expect(await listRecentMatches(db)).toHaveLength(50);
  });
});
