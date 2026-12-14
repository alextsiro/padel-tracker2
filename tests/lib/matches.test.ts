import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Client } from '@libsql/client';
import { freshDb } from '../helpers';
import { computeLeaderboard } from '../../lib/stats';
import { legacyNameKey } from '../../lib/players';
import {
  checkMatchOwner,
  deleteMatch,
  getMatchPlayerIds,
  listMatchesPage,
  parseMatchId,
  updateMatch,
  MAX_PAGE_SIZE,
  MatchInputError,
  parsePagination,
  recordMatch,
  validateMatchInput,
  type MatchInput,
} from '../../lib/matches';

let db: Client;
const ids: Record<string, number> = {};

async function addUser(name: string): Promise<number> {
  const res = await db.execute({
    sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, 'hash', 0)`,
    args: [name, legacyNameKey(name), `${name.toLowerCase()}@test.com`],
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
  // #81: SQLite LOWER() folds only ASCII, so before the stored name key a
  // match typed as "émile" created a separate guest next to "Émile".
  it('links a name typed in another Unicode case to the existing user', async () => {
    const emileId = await addUser('Émile');
    const usersBefore = await count('users');
    const result = await recordMatch(db, input({ team1_player2: { username: 'émile' } }), ids.Alex);
    expect(result.players[1]).toEqual({ id: emileId, username: 'Émile' });
    expect(await count('users')).toBe(usersBefore);
    const links = await db.execute({
      sql: 'SELECT user_id FROM match_players WHERE match_id = ? AND team = 1 AND position = 2',
      args: [result.matchId],
    });
    expect(Number(links.rows[0].user_id)).toBe(emileId);
  });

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
      recordMatch(db, input({ team1_player2: { username: 'ALEX' } }), ids.Alex)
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

async function insertMatch(createdAt: string | null, createdBy = ids.Alex, sets = 1): Promise<number> {
  const res = await db.execute({
    sql: `INSERT INTO matches (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by, created_at)
          VALUES ('Alex', 'Bob', 'Cara', 'Dana', ?, 0, ?, COALESCE(?, CURRENT_TIMESTAMP))`,
    args: [sets, createdBy, createdAt],
  });
  return Number(res.lastInsertRowid);
}

describe('parsePagination', () => {
  it('defaults to page 1 and 50 per page when both are missing', () => {
    expect(parsePagination(null, null)).toEqual({ ok: true, pagination: { page: 1, pageSize: 50 } });
  });

  it('accepts whole numbers', () => {
    expect(parsePagination('3', '10')).toEqual({ ok: true, pagination: { page: 3, pageSize: 10 } });
    expect(parsePagination(' 2 ', null)).toEqual({ ok: true, pagination: { page: 2, pageSize: 50 } });
  });

  it('caps pageSize at the maximum', () => {
    expect(parsePagination('1', '51')).toEqual({
      ok: true,
      pagination: { page: 1, pageSize: MAX_PAGE_SIZE },
    });
    expect(parsePagination(null, '1000')).toEqual({ ok: true, pagination: { page: 1, pageSize: 50 } });
  });

  it.each(['0', '-1', 'abc', '1.5', '', '1e3', '99999999999999999999'])(
    'rejects page %j',
    (page) => {
      expect(parsePagination(page, null)).toEqual({
        ok: false,
        error: 'page must be a whole number of at least 1',
      });
    }
  );

  it.each(['0', '-5', 'ten', '2.5', ''])('rejects pageSize %j', (pageSize) => {
    expect(parsePagination(null, pageSize)).toEqual({
      ok: false,
      error: 'pageSize must be a whole number of at least 1',
    });
  });
});

describe('listMatchesPage', () => {
  it('returns an empty page and total 0 when there are no matches', async () => {
    expect(await listMatchesPage(db, { page: 1, pageSize: 10 })).toEqual({
      matches: [],
      total: 0,
      page: 1,
      pageSize: 10,
    });
  });

  it('returns matches newest first with the recorder username', async () => {
    await insertMatch('2026-01-01 10:00:00', ids.Bob, 2);
    await insertMatch('2026-02-01 10:00:00', ids.Cara, 1);
    const { matches, total } = await listMatchesPage(db, { page: 1, pageSize: 50 });
    expect(total).toBe(2);
    expect(matches.map((r) => [r.team1_sets, r.recorded_by])).toEqual([
      [1, 'Cara'],
      [2, 'Bob'],
    ]);
  });

  it('breaks created_at ties by id, newest id first', async () => {
    const first = await insertMatch('2026-03-01 10:00:00');
    const second = await insertMatch('2026-03-01 10:00:00');
    const older = await insertMatch('2026-01-01 10:00:00');
    const { matches } = await listMatchesPage(db, { page: 1, pageSize: 50 });
    expect(matches.map((r) => Number(r.id))).toEqual([second, first, older]);
  });

  it('visits every match exactly once across pages, even with equal timestamps', async () => {
    // 23 matches over 3 timestamps, inserted out of order, so most share a created_at.
    const stamps = ['2026-01-02 09:00:00', '2026-01-01 09:00:00', '2026-01-03 09:00:00', '2026-01-02 09:00:00'];
    const inserted: number[] = [];
    for (let i = 0; i < 23; i++) inserted.push(await insertMatch(stamps[i % stamps.length]));

    const seen: number[] = [];
    for (let page = 1; page <= 5; page++) {
      const res = await listMatchesPage(db, { page, pageSize: 5 });
      expect(res.total).toBe(23);
      expect(res.matches.length).toBe(page < 5 ? 5 : 3);
      seen.push(...res.matches.map((r) => Number(r.id)));
    }
    expect(seen).toHaveLength(23);
    expect(new Set(seen).size).toBe(23);
    expect([...seen].sort((a, b) => a - b)).toEqual([...inserted].sort((a, b) => a - b));

    // The pages concatenated equal the full ordered list.
    const all = await listMatchesPage(db, { page: 1, pageSize: 50 });
    expect(all.matches.map((r) => Number(r.id))).toEqual(seen);
  });

  it('returns no matches but the real total for a page past the end', async () => {
    await insertMatch(null);
    await insertMatch(null);
    expect(await listMatchesPage(db, { page: 3, pageSize: 2 })).toEqual({
      matches: [],
      total: 2,
      page: 3,
      pageSize: 2,
    });
  });

  it('returns at most 50 matches and caps an oversized or invalid pageSize', async () => {
    await db.batch(
      Array.from({ length: 55 }, () => ({
        sql: `INSERT INTO matches (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by)
              VALUES ('Alex', 'Bob', 'Cara', 'Dana', 1, 0, ?)`,
        args: [ids.Alex],
      })),
      'write'
    );
    const big = await listMatchesPage(db, { page: 1, pageSize: 500 });
    expect(big.matches).toHaveLength(50);
    expect(big.pageSize).toBe(50);
    expect(big.total).toBe(55);

    const second = await listMatchesPage(db, { page: 2, pageSize: 50 });
    expect(second.matches).toHaveLength(5);

    const clamped = await listMatchesPage(db, { page: 0, pageSize: 0 });
    expect(clamped).toMatchObject({ page: 1, pageSize: 1 });
    expect(clamped.matches).toHaveLength(1);
  });
});

async function links(matchId: number): Promise<[number, number, number][]> {
  const { rows } = await db.execute({
    sql: 'SELECT user_id, team, position FROM match_players WHERE match_id = ? ORDER BY team, position',
    args: [matchId],
  });
  return rows.map((r) => [Number(r.user_id), Number(r.team), Number(r.position)]);
}

async function wins(userId: number): Promise<[number, number] | undefined> {
  const entry = (await computeLeaderboard(db)).find((e) => e.user_id === userId);
  return entry ? [entry.matches_played, entry.wins] : undefined;
}

describe('parseMatchId', () => {
  it('accepts whole numbers of at least 1', () => {
    expect(parseMatchId('1')).toBe(1);
    expect(parseMatchId('42')).toBe(42);
  });

  it.each(['', 'abc', '0', '-3', '1.5', '01', ' 1', '1e3', '99999999999999999999'])(
    'rejects %j',
    (raw) => {
      expect(parseMatchId(raw)).toBeNull();
    }
  );
});

describe('checkMatchOwner', () => {
  it('tells the owner, another user and an unknown id apart', async () => {
    const { matchId } = await recordMatch(db, input(), ids.Alex);
    expect(await checkMatchOwner(db, matchId, ids.Alex)).toBe('ok');
    expect(await checkMatchOwner(db, matchId, ids.Bob)).toBe('forbidden');
    expect(await checkMatchOwner(db, matchId + 1000, ids.Alex)).toBe('not_found');
  });
});

describe('updateMatch', () => {
  it('replaces the sets, the player names and the links, and the leaderboard follows', async () => {
    const { matchId } = await recordMatch(db, input(), ids.Alex);
    expect(await wins(ids.Alex)).toEqual([1, 1]);

    const result = await updateMatch(
      db,
      matchId,
      input({
        team1_player1: { userId: ids.Dana },
        team2_player2: { userId: ids.Alex },
        team1Sets: 0,
        team2Sets: 3,
      }),
      ids.Alex
    );

    expect(result).toEqual({
      status: 'ok',
      matchId,
      players: [
        { id: ids.Dana, username: 'Dana' },
        { id: ids.Bob, username: 'Bob' },
        { id: ids.Cara, username: 'Cara' },
        { id: ids.Alex, username: 'Alex' },
      ],
    });
    const { rows } = await db.execute({ sql: 'SELECT * FROM matches WHERE id = ?', args: [matchId] });
    expect(rows[0]).toMatchObject({
      team1_player1: 'Dana',
      team1_player2: 'Bob',
      team2_player1: 'Cara',
      team2_player2: 'Alex',
      team1_sets: 0,
      team2_sets: 3,
      created_by: ids.Alex,
    });
    expect(await links(matchId)).toEqual([
      [ids.Dana, 1, 1],
      [ids.Bob, 1, 2],
      [ids.Cara, 2, 1],
      [ids.Alex, 2, 2],
    ]);
    expect(await count('match_players')).toBe(4);
    // Alex moved to the winning team 2.
    expect(await wins(ids.Alex)).toEqual([1, 1]);
    expect(await wins(ids.Bob)).toEqual([1, 0]);
  });

  it('creates a guest for a new name inside the edit', async () => {
    const { matchId } = await recordMatch(db, input(), ids.Alex);
    const result = await updateMatch(db, matchId, input({ team2_player2: 'Edit Guest' }), ids.Alex);
    expect(result.status).toBe('ok');
    const { rows } = await db.execute(`SELECT id, is_guest FROM users WHERE username = 'Edit Guest'`);
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].is_guest)).toBe(1);
    expect((await links(matchId))[3][0]).toBe(Number(rows[0].id));
  });

  it('refuses another user with forbidden and leaves the match unchanged', async () => {
    const { matchId } = await recordMatch(db, input(), ids.Alex);
    const result = await updateMatch(db, matchId, input({ team1Sets: 0, team2Sets: 5 }), ids.Bob);
    expect(result).toEqual({ status: 'forbidden' });
    const { rows } = await db.execute({ sql: 'SELECT team1_sets, team2_sets FROM matches WHERE id = ?', args: [matchId] });
    expect([rows[0].team1_sets, rows[0].team2_sets]).toEqual([2, 1]);
  });

  it('returns not_found for an unknown match without creating guests', async () => {
    const users = await count('users');
    const result = await updateMatch(db, 999999, input({ team2_player2: 'Ghost Guest' }), ids.Alex);
    expect(result).toEqual({ status: 'not_found' });
    expect(await count('users')).toBe(users);
  });

  it('throws MatchInputError for the same player twice and keeps the old links', async () => {
    const { matchId } = await recordMatch(db, input(), ids.Alex);
    const err = await updateMatch(db, matchId, input({ team2_player2: { userId: ids.Alex } }), ids.Alex).catch(
      (e) => e
    );
    expect(err).toBeInstanceOf(MatchInputError);
    expect(await links(matchId)).toHaveLength(4);
    expect((await links(matchId))[3][0]).toBe(ids.Dana);
  });

  it('adds links to a legacy match that had none', async () => {
    const res = await db.execute({
      sql: `INSERT INTO matches (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by)
            VALUES ('Alex', 'Bob', 'Cara', 'Dana', 1, 0, ?)`,
      args: [ids.Alex],
    });
    const matchId = Number(res.lastInsertRowid);
    const result = await updateMatch(db, matchId, input(), ids.Alex);
    expect(result.status).toBe('ok');
    expect(await links(matchId)).toHaveLength(4);
  });

  describe('when a write in the batch fails', () => {
    afterEach(async () => {
      await db.execute('DROP TRIGGER IF EXISTS fail_edit_link');
    });

    it('rolls back the match row, the old links and new guests', async () => {
      const { matchId } = await recordMatch(db, input(), ids.Alex);
      await db.execute(`
        CREATE TRIGGER fail_edit_link BEFORE INSERT ON match_players
        WHEN NEW.team = 2 AND NEW.position = 2
        BEGIN SELECT RAISE(ABORT, 'link failed'); END
      `);
      const users = await count('users');
      const err = await updateMatch(
        db,
        matchId,
        input({ team1_player2: 'Rollback Guest', team1Sets: 0, team2Sets: 4 }),
        ids.Alex
      ).catch((e) => e);
      expect(err).toBeInstanceOf(Error);
      expect(err).not.toBeInstanceOf(MatchInputError);
      expect(await count('users')).toBe(users);
      const { rows } = await db.execute({ sql: 'SELECT team1_player2, team1_sets FROM matches WHERE id = ?', args: [matchId] });
      expect([rows[0].team1_player2, rows[0].team1_sets]).toEqual(['Bob', 2]);
      expect((await links(matchId)).map((l) => l[0])).toEqual([ids.Alex, ids.Bob, ids.Cara, ids.Dana]);
    });

    it('reports not_found when the match is deleted between the check and the write', async () => {
      const { matchId } = await recordMatch(db, input(), ids.Alex);
      // Another request deletes the match after the owner check, just
      // before the write batch runs.
      const racing = {
        execute: (stmt: Parameters<Client['execute']>[0]) => db.execute(stmt),
        batch: async (stmts: Parameters<Client['batch']>[0], mode: Parameters<Client['batch']>[1]) => {
          await db.batch(['DELETE FROM match_players', 'DELETE FROM matches'], 'write');
          return db.batch(stmts, mode);
        },
      } as unknown as Client;
      const users = await count('users');
      const result = await updateMatch(racing, matchId, input({ team1_player2: 'Race Guest' }), ids.Alex);
      expect(result).toEqual({ status: 'not_found' });
      expect(await count('users')).toBe(users);
    });
  });
});

describe('deleteMatch', () => {
  it('deletes the match and its links, and the leaderboard follows', async () => {
    const { matchId } = await recordMatch(db, input(), ids.Alex);
    const other = await recordMatch(db, input({ team1Sets: 0, team2Sets: 2 }), ids.Alex);
    expect(await wins(ids.Alex)).toEqual([2, 1]);

    expect(await deleteMatch(db, matchId, ids.Alex)).toEqual({ status: 'ok', matchId });

    expect(await count('matches')).toBe(1);
    expect(await links(matchId)).toEqual([]);
    expect(await links(other.matchId)).toHaveLength(4);
    expect(await wins(ids.Alex)).toEqual([1, 0]);
  });

  it('refuses another user with forbidden and deletes nothing', async () => {
    const { matchId } = await recordMatch(db, input(), ids.Alex);
    expect(await deleteMatch(db, matchId, ids.Cara)).toEqual({ status: 'forbidden' });
    expect(await count('matches')).toBe(1);
    expect(await count('match_players')).toBe(4);
  });

  it('returns not_found for an unknown match', async () => {
    expect(await deleteMatch(db, 999999, ids.Alex)).toEqual({ status: 'not_found' });
  });

  it('returns not_found when the match disappears between the check and the delete', async () => {
    const { matchId } = await recordMatch(db, input(), ids.Alex);
    const racing = {
      execute: (stmt: Parameters<Client['execute']>[0]) => db.execute(stmt),
      batch: async (stmts: Parameters<Client['batch']>[0], mode: Parameters<Client['batch']>[1]) => {
        await db.batch([`DELETE FROM match_players`, `DELETE FROM matches`], 'write');
        return db.batch(stmts, mode);
      },
    } as unknown as Client;
    expect(await deleteMatch(racing, matchId, ids.Alex)).toEqual({ status: 'not_found' });
  });
});

describe('getMatchPlayerIds', () => {
  it('returns the players of each match in slot order and skips matches without links', async () => {
    const first = await recordMatch(db, input(), ids.Alex);
    const second = await recordMatch(
      db,
      input({ team1_player1: { userId: ids.Dana }, team2_player2: { userId: ids.Alex } }),
      ids.Bob
    );
    const legacy = await db.execute({
      sql: `INSERT INTO matches (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by)
            VALUES ('W', 'X', 'Y', 'Z', 1, 0, ?)`,
      args: [ids.Alex],
    });
    const map = await getMatchPlayerIds(db, [first.matchId, second.matchId, Number(legacy.lastInsertRowid)]);
    expect(map.get(first.matchId)?.map((p) => p.username)).toEqual(['Alex', 'Bob', 'Cara', 'Dana']);
    expect(map.get(second.matchId)?.map((p) => p.id)).toEqual([ids.Dana, ids.Bob, ids.Cara, ids.Alex]);
    expect(map.has(Number(legacy.lastInsertRowid))).toBe(false);
  });

  it('places each link by team and position and skips matches with fewer than four links', async () => {
    // Legacy match "Ann, ann, Bob, Cat": the backfill links Ann once, so
    // team 1 position 2 has no link.
    const legacy = await db.execute({
      sql: `INSERT INTO matches (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by)
            VALUES ('Ann', 'ann', 'Bob', 'Cat', 1, 0, ?)`,
      args: [ids.Alex],
    });
    const legacyId = Number(legacy.lastInsertRowid);
    for (const [userId, team, position] of [
      [ids.Alex, 1, 1],
      [ids.Bob, 2, 1],
      [ids.Cara, 2, 2],
    ]) {
      await db.execute({
        sql: 'INSERT INTO match_players (match_id, user_id, team, position) VALUES (?, ?, ?, ?)',
        args: [legacyId, userId, team, position],
      });
    }
    // A full match whose links were inserted out of slot order.
    const full = await db.execute({
      sql: `INSERT INTO matches (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by)
            VALUES ('Alex', 'Bob', 'Cara', 'Dana', 1, 0, ?)`,
      args: [ids.Alex],
    });
    const fullId = Number(full.lastInsertRowid);
    for (const [userId, team, position] of [
      [ids.Dana, 2, 2],
      [ids.Bob, 1, 2],
      [ids.Cara, 2, 1],
      [ids.Alex, 1, 1],
    ]) {
      await db.execute({
        sql: 'INSERT INTO match_players (match_id, user_id, team, position) VALUES (?, ?, ?, ?)',
        args: [fullId, userId, team, position],
      });
    }

    const map = await getMatchPlayerIds(db, [legacyId, fullId]);
    expect(map.has(legacyId)).toBe(false);
    expect(map.get(fullId)?.map((p) => p.id)).toEqual([ids.Alex, ids.Bob, ids.Cara, ids.Dana]);
  });

  it('returns an empty map without querying for no ids', async () => {
    const map = await getMatchPlayerIds({} as Client, []);
    expect(map.size).toBe(0);
  });
});

// #155: the watch sends "Guest 1" to "Guest 3" as plain names. Each account
// that records a match with them gets its own guest players.
describe('guests per account (#155)', () => {
  async function guestRow(id: number): Promise<{ username: string; owner: number | null; isGuest: number }> {
    const { rows } = await db.execute({
      sql: 'SELECT username, guest_owner_id, is_guest FROM users WHERE id = ?',
      args: [id],
    });
    const owner = rows[0].guest_owner_id;
    return { username: String(rows[0].username), owner: owner === null ? null : Number(owner), isGuest: Number(rows[0].is_guest) };
  }

  it("does not merge two accounts' 'Guest 1' in the matches or the leaderboard", async () => {
    // Alex records with his Guest 1 as partner; Cara records with hers.
    const a = await recordMatch(
      db,
      input({ team1_player2: 'Guest 1', team2_player1: { userId: ids.Cara }, team1Sets: 2, team2Sets: 0 }),
      ids.Alex
    );
    const c = await recordMatch(
      db,
      input({
        team1_player1: { userId: ids.Cara },
        team1_player2: 'Guest 1',
        team2_player1: { userId: ids.Alex },
        team1Sets: 0,
        team2Sets: 2,
      }),
      ids.Cara
    );
    const alexGuest = a.players[1].id;
    const caraGuest = c.players[1].id;
    expect(a.players[1].username).toBe('Guest 1');
    expect(c.players[1].username).toBe('Guest 1');
    expect(caraGuest).not.toBe(alexGuest);
    expect(await guestRow(alexGuest)).toEqual({ username: 'Guest 1', owner: ids.Alex, isGuest: 1 });
    expect(await guestRow(caraGuest)).toEqual({ username: 'Guest 1', owner: ids.Cara, isGuest: 1 });

    // Each account's next "Guest 1" is its own guest again.
    const again = await recordMatch(db, input({ team1_player2: ' guest 1 ' }), ids.Alex);
    expect(again.players[1].id).toBe(alexGuest);

    const board = await computeLeaderboard(db);
    const guests = board.filter((e) => e.player_name === 'Guest 1');
    expect(guests.map((e) => [e.user_id, e.matches_played, e.wins, e.losses]).sort()).toEqual(
      [
        [alexGuest, 2, 2, 0],
        [caraGuest, 1, 0, 1],
      ].sort()
    );
  });

  it("never links a plain guest name to a registered account with that name", async () => {
    const account = await addUser('Guest 2');
    const result = await recordMatch(db, input({ team2_player2: 'Guest 2' }), ids.Alex);
    expect(result.players[3].username).toBe('Guest 2');
    expect(result.players[3].id).not.toBe(account);
    expect(await guestRow(result.players[3].id)).toEqual({ username: 'Guest 2', owner: ids.Alex, isGuest: 1 });
    // Picked by id, or typed as { username }, it is the account.
    const byName = await recordMatch(db, input({ team2_player2: { username: 'guest 2' } }), ids.Alex);
    expect(byName.players[3].id).toBe(account);
  });

  it("refuses another account's guest by id", async () => {
    const cara = await recordMatch(
      db,
      input({ team1_player1: { userId: ids.Cara }, team2_player1: 'Cara Guest', team1_player2: { userId: ids.Alex } }),
      ids.Cara
    );
    const caraGuest = cara.players[2].id;
    const err = await recordMatch(db, input({ team2_player2: { userId: caraGuest } }), ids.Alex).catch((e) => e);
    expect(err).toBeInstanceOf(MatchInputError);
    expect(err.message).toBe('Player must include userId or username');
  });

  it('resolves guests for the editor when a match is edited', async () => {
    const { matchId, players } = await recordMatch(db, input({ team2_player2: 'Guest 3' }), ids.Alex);
    const result = await updateMatch(db, matchId, input({ team2_player2: 'guest 3', team1Sets: 1 }), ids.Alex);
    expect(result).toMatchObject({ status: 'ok' });
    expect((result as { players: { id: number }[] }).players[3].id).toBe(players[3].id);
  });
});

describe('guest names that differ only in punctuation or spacing (#62)', () => {
  // Owner decision on #62: such names are one guest of the recording account,
  // because they share its guest email guest+<ownerId>+<slug>@players.local.
  const variants = ['Ann-Lee', 'ann  lee', 'ANN_LEE', ' Ann.Lee ', 'ann--lee!'];

  // #181: each test starts with no guests, so it passes alone (-t) and in any
  // order. The file-level beforeEach has already removed the links to them.
  beforeEach(async () => {
    await db.execute('DELETE FROM users WHERE is_guest = 1');
  });

  async function annLeeGuests(): Promise<{ id: number; username: string; owner: number; email: string }[]> {
    const { rows } = await db.execute(
      `SELECT id, username, guest_owner_id, email FROM users
       WHERE is_guest = 1 AND email LIKE 'guest+%+ann-lee@players.local' ORDER BY id`
    );
    return rows.map((r) => ({
      id: Number(r.id),
      username: String(r.username),
      owner: Number(r.guest_owner_id),
      email: String(r.email),
    }));
  }

  it('resolves every variant to the first guest, typed as { username } or as a plain string', async () => {
    const first = await recordMatch(db, input({ team2_player2: { username: 'Ann Lee' } }), ids.Alex);
    const guestId = first.players[3].id;
    expect(first.players[3].username).toBe('Ann Lee');

    for (const name of variants) {
      const web = await recordMatch(db, input({ team2_player2: { username: name } }), ids.Alex);
      expect(web.players[3]).toEqual({ id: guestId, username: 'Ann Lee' });
      const watch = await recordMatch(db, input({ team2_player2: name }), ids.Alex);
      expect(watch.players[3]).toEqual({ id: guestId, username: 'Ann Lee' });
    }

    // One guest row, named as first entered, and every match links it.
    expect(await annLeeGuests()).toEqual([
      { id: guestId, username: 'Ann Lee', owner: ids.Alex, email: `guest+${ids.Alex}+ann-lee@players.local` },
    ]);
    const links = await db.execute({ sql: 'SELECT COUNT(*) AS n FROM match_players WHERE user_id = ?', args: [guestId] });
    expect(Number(links.rows[0].n)).toBe(1 + 2 * variants.length);
  });

  it('refuses two variants in one match as the same person and creates nothing', async () => {
    const users = await count('users');
    for (const [a, b] of [
      ['Bo Day', 'Bo-Day'],
      [{ username: 'Bo Day' }, 'bo_day'],
      ['Ann Lee', { username: 'ann-lee' }],
    ] as const) {
      const err = await recordMatch(db, input({ team2_player1: a, team2_player2: b }), ids.Alex).catch((e) => e);
      expect(err).toBeInstanceOf(MatchInputError);
      expect(err.message).toBe('All four players must be different people');
    }
    expect(await count('users')).toBe(users);
    expect(await count('matches')).toBe(0);
  });

  it('keeps the same names recorded by another account a separate guest', async () => {
    const first = await recordMatch(db, input({ team2_player2: { username: 'Ann Lee' } }), ids.Alex);
    const [alexGuest] = await annLeeGuests();
    expect(alexGuest).toEqual({
      id: first.players[3].id,
      username: 'Ann Lee',
      owner: ids.Alex,
      email: `guest+${ids.Alex}+ann-lee@players.local`,
    });
    const cara = input({ team1_player1: { userId: ids.Cara }, team2_player1: { userId: ids.Alex } });

    const viaWatch = await recordMatch(db, { ...cara, team2_player2: 'Ann-Lee' }, ids.Cara);
    const caraGuest = viaWatch.players[3];
    expect(caraGuest.username).toBe('Ann-Lee');
    expect(caraGuest.id).not.toBe(alexGuest.id);

    for (const name of ['Ann Lee', 'ann  lee']) {
      const viaWeb = await recordMatch(db, { ...cara, team2_player2: { username: name } }, ids.Cara);
      expect(viaWeb.players[3]).toEqual(caraGuest);
    }
    // Alex's own "Ann-Lee" is still his guest.
    const alex = await recordMatch(db, input({ team2_player2: 'Ann-Lee' }), ids.Alex);
    expect(alex.players[3].id).toBe(alexGuest.id);

    expect(await annLeeGuests()).toEqual([
      alexGuest,
      { id: caraGuest.id, username: 'Ann-Lee', owner: ids.Cara, email: `guest+${ids.Cara}+ann-lee@players.local` },
    ]);
  });
});
