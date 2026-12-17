import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { Client, InStatement } from '@libsql/client';
import { freshDb } from '../helpers';
import { POST as start } from '@/app/api/watch/live/route';
import { POST as end } from '@/app/api/watch/live/end/route';
import { POST as submitMatch } from '@/app/api/matches/route';
import { signToken } from '@/lib/auth';
import { cleanUpStaleLiveMatches, STALE_CLEANUP_INTERVAL_MS } from '@/lib/live-match-routes';
import { LIVE_MATCH_STALE_MS, upsertLiveMatch } from '@/lib/live-matches';
import { legacyNameKey } from '@/lib/players';

const TEST_SECRET = 'test-secret-0123456789abcdef0123456789';

let db: Client;
const ids: Record<string, number> = {};

async function addUser(name: string, guestOwner: number | null = null): Promise<number> {
  const res = await db.execute({
    sql: `INSERT INTO users (username, username_key, email, password, is_guest, guest_owner_id)
          VALUES (?, ?, ?, 'hash', ?, ?)`,
    args: [name, legacyNameKey(name), `${name.toLowerCase()}@test.com`, guestOwner === null ? 0 : 1, guestOwner],
  });
  return Number(res.lastInsertRowid);
}

beforeAll(async () => {
  db = await freshDb();
  for (const name of ['Alex', 'Bob', 'Cara', 'Dana', 'Eve']) ids[name] = await addUser(name);
  ids.Guesty = await addUser('Guesty', ids.Alex);
});

beforeEach(() => {
  vi.stubEnv('JWT_SECRET', TEST_SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function post(
  path: string,
  user: string | null,
  body: unknown,
  headers: Record<string, string> = {}
): Promise<NextRequest> {
  const all: Record<string, string> = { 'content-type': 'application/json', ...headers };
  if (user) {
    const token = await signToken({ userId: ids[user], username: user, email: `${user.toLowerCase()}@test.com` });
    all.authorization = `Bearer ${token}`;
  }
  return new NextRequest(`http://test${path}`, {
    method: 'POST',
    headers: all,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const STATE = {
  points: ['15', '0'],
  games: [1, 0],
  sets: [0, 0],
  server: 1,
  tieBreak: false,
  finished: false,
};

function startBody(overrides: Record<string, unknown> = {}) {
  return {
    key: 'w-live-1',
    players: { partner: { userId: ids.Bob }, opponent1: { userId: ids.Cara }, opponent2: { userId: ids.Dana } },
    state: STATE,
    ...overrides,
  };
}

async function liveRows(scorer: string, key: string) {
  const { rows } = await db.execute({
    sql: 'SELECT * FROM live_matches WHERE scorer_id = ? AND client_key = ?',
    args: [ids[scorer], key],
  });
  return rows;
}

async function expectError(res: Response, status: number, error: string) {
  expect(res.status).toBe(status);
  expect(await res.json()).toEqual({ error });
}

describe('POST /api/watch/live', () => {
  it('returns 401 without a token', async () => {
    await expectError(await start(await post('/api/watch/live', null, startBody())), 401, 'Unauthorized');
  });

  it('returns 401 for an invalid token', async () => {
    const res = await start(await post('/api/watch/live', null, startBody(), { authorization: 'Bearer nope' }));
    await expectError(res, 401, 'Invalid token');
  });

  it('starts a live match, stores the validated state and drops unknown fields', async () => {
    const res = await start(
      await post(
        '/api/watch/live',
        'Alex',
        startBody({
          key: 'w-start',
          extra: 'ignored',
          state: { ...STATE, points: ['AD', 40], colour: 'red' },
        })
      )
    );
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text.length).toBeLessThan(32);
    const { id } = JSON.parse(text);
    expect(Number.isInteger(id)).toBe(true);

    const [row] = await liveRows('Alex', 'w-start');
    expect(Number(row.id)).toBe(id);
    expect([row.partner_id, row.opponent1_id, row.opponent2_id].map(Number)).toEqual([ids.Bob, ids.Cara, ids.Dana]);
    expect(JSON.parse(String(row.state))).toEqual({
      points: ['AD', '40'],
      games: [1, 0],
      sets: [0, 0],
      server: 1,
      tieBreak: false,
      finished: false,
    });
  });

  it('updates the same key from the same user and keeps the id', async () => {
    const first = await (await start(await post('/api/watch/live', 'Alex', startBody({ key: 'w-update' })))).json();
    const res = await start(
      await post(
        '/api/watch/live',
        'Alex',
        startBody({
          key: 'w-update',
          players: { partner: 'Guest 1', opponent1: { userId: ids.Cara }, opponent2: { userId: ids.Eve } },
          state: { points: ['6', '5'], games: [6, 6], sets: [1, 0], server: 2, tieBreak: true, finished: false },
        })
      )
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: first.id });

    const rows = await liveRows('Alex', 'w-update');
    expect(rows).toHaveLength(1);
    expect(rows[0].partner_id).toBeNull();
    expect(rows[0].partner_name).toBe('Guest 1');
    expect(Number(rows[0].opponent2_id)).toBe(ids.Eve);
    expect(JSON.parse(String(rows[0].state))).toMatchObject({ points: ['6', '5'], tieBreak: true, server: 2 });
  });

  it('gives another scorer with the same key a row of its own', async () => {
    const a = await (await start(await post('/api/watch/live', 'Alex', startBody({ key: 'w-shared' })))).json();
    const b = await (
      await start(
        await post(
          '/api/watch/live',
          'Bob',
          startBody({
            key: 'w-shared',
            players: { partner: { userId: ids.Alex }, opponent1: 'Guest 1', opponent2: 'Guest 2' },
          })
        )
      )
    ).json();
    expect(b.id).not.toBe(a.id);
  });

  it('accepts guest names, normalised, next to accounts', async () => {
    const res = await start(
      await post(
        '/api/watch/live',
        'Alex',
        startBody({ key: 'w-guests', players: { partner: '  Guest   1 ', opponent1: 'Guest 2', opponent2: { userId: ids.Dana } } })
      )
    );
    expect(res.status).toBe(200);
    const [row] = await liveRows('Alex', 'w-guests');
    expect(row.partner_name).toBe('Guest 1');
    expect(row.opponent1_name).toBe('Guest 2');
  });

  describe('400 for invalid input', () => {
    async function startWith(body: unknown) {
      return start(await post('/api/watch/live', 'Alex', body));
    }

    it('refuses a body that is not JSON or not an object', async () => {
      await expectError(await startWith('{nope'), 400, 'Invalid JSON body');
      await expectError(await startWith([1]), 400, 'Body must be a JSON object');
      await expectError(await startWith(null), 400, 'Body must be a JSON object');
    });

    it.each([
      ['missing', undefined, 'key is required'],
      ['null', null, 'key is required'],
      ['a number', 12, 'key must be a string'],
      ['empty', '', 'key must be 1 to 64 characters'],
      ['too long', 'k'.repeat(65), 'key must be 1 to 64 characters'],
      ['too long in UTF-16', '😀'.repeat(33), 'key must be 1 to 64 characters'],
    ])('refuses a key that is %s', async (_what, key, error) => {
      await expectError(await startWith(startBody({ key })), 400, error);
    });

    it('accepts a key of exactly 64 characters', async () => {
      expect((await startWith(startBody({ key: 'k'.repeat(64) }))).status).toBe(200);
    });

    it.each([
      ['missing', undefined, 'players must be an object with partner, opponent1 and opponent2'],
      ['an array', [1, 2, 3], 'players must be an object with partner, opponent1 and opponent2'],
      ['missing a player', { partner: { userId: 2 }, opponent1: 'Guest 1' }, 'players.opponent2 is required'],
      ['a number slot', { partner: 5, opponent1: 'Guest 1', opponent2: 'Guest 2' }, 'players.partner must be {"userId": <id>} or a guest name'],
      ['a string id', { partner: { userId: '5' }, opponent1: 'Guest 1', opponent2: 'Guest 2' }, 'players.partner must be {"userId": <id>} or a guest name'],
      ['a zero id', { partner: 'Guest 1', opponent1: { userId: 0 }, opponent2: 'Guest 2' }, 'players.opponent1 must be {"userId": <id>} or a guest name'],
      ['a username object', { partner: { username: 'Bob' }, opponent1: 'Guest 1', opponent2: 'Guest 2' }, 'players.partner must be {"userId": <id>} or a guest name'],
      ['a short guest name', { partner: 'Guest 1', opponent1: 'Guest 2', opponent2: ' x ' }, 'players.opponent2 must be at least 2 characters'],
      ['a long guest name', { partner: 'G'.repeat(41), opponent1: 'Guest 1', opponent2: 'Guest 2' }, 'players.partner must be at most 40 characters'],
    ])('refuses players that are %s', async (_what, players, error) => {
      await expectError(await startWith(startBody({ players })), 400, error);
    });

    it('refuses the caller as a player', async () => {
      const players = { partner: { userId: ids.Alex }, opponent1: 'Guest 1', opponent2: 'Guest 2' };
      await expectError(await startWith(startBody({ players })), 400, 'players.partner cannot be you; you are the scorer');
    });

    it('refuses a guest account id', async () => {
      const players = { partner: { userId: ids.Bob }, opponent1: { userId: ids.Guesty }, opponent2: 'Guest 2' };
      await expectError(
        await startWith(startBody({ players })),
        400,
        `players.opponent1: player ${ids.Guesty} is a guest; send the guest's name instead`
      );
    });

    it('refuses an unknown user id', async () => {
      const players = { partner: { userId: ids.Bob }, opponent1: 'Guest 1', opponent2: { userId: 99999 } };
      await expectError(await startWith(startBody({ players })), 400, 'players.opponent2: no player with id 99999');
    });

    it.each([
      ['the same account twice', () => ({ partner: { userId: ids.Bob }, opponent1: { userId: ids.Bob }, opponent2: 'Guest 1' })],
      ['the same guest twice', () => ({ partner: { userId: ids.Bob }, opponent1: 'Ann Lee', opponent2: 'ann-lee' })],
    ])('refuses %s', async (_what, players) => {
      await expectError(await startWith(startBody({ players: players() })), 400, 'All four players must be different people');
    });

    it.each([
      ['not an object', 'x', 'state must be an object'],
      ['missing', undefined, 'state must be an object'],
      ['points with one value', { ...STATE, points: ['15'] }, 'state.points must be two scores of 1 to 8 characters'],
      ['points with an empty value', { ...STATE, points: ['', '0'] }, 'state.points must be two scores of 1 to 8 characters'],
      ['points too long', { ...STATE, points: ['123456789', '0'] }, 'state.points must be two scores of 1 to 8 characters'],
      ['points of a wrong type', { ...STATE, points: [true, '0'] }, 'state.points must be two scores of 1 to 8 characters'],
      ['negative points', { ...STATE, points: [-1, '0'] }, 'state.points must be two scores of 1 to 8 characters'],
      ['games as strings', { ...STATE, games: ['1', '0'] }, 'state.games must be two whole numbers from 0 to 99'],
      ['fractional games', { ...STATE, games: [1.5, 0] }, 'state.games must be two whole numbers from 0 to 99'],
      ['too many games', { ...STATE, games: [100, 0] }, 'state.games must be two whole numbers from 0 to 99'],
      ['sets not a list', { ...STATE, sets: 1 }, 'state.sets must be two whole numbers from 0 to 20'],
      ['negative sets', { ...STATE, sets: [0, -1] }, 'state.sets must be two whole numbers from 0 to 20'],
      ['too many sets', { ...STATE, sets: [21, 0] }, 'state.sets must be two whole numbers from 0 to 20'],
      ['server 3', { ...STATE, server: 3 }, 'state.server must be 1 or 2'],
      ['server as a string', { ...STATE, server: '1' }, 'state.server must be 1 or 2'],
      ['tieBreak as a string', { ...STATE, tieBreak: 'no' }, 'state.tieBreak must be true or false'],
      ['finished missing', { ...STATE, finished: undefined }, 'state.finished must be true or false'],
    ])('refuses a state with %s', async (_what, state, error) => {
      await expectError(await startWith(startBody({ state })), 400, error);
    });

    it('stores nothing for a refused request', async () => {
      await startWith(startBody({ key: 'w-refused', state: { ...STATE, server: 0 } }));
      expect(await liveRows('Alex', 'w-refused')).toHaveLength(0);
    });
  });

  it('refuses a key under which the caller already saved a match, and removes its live row', async () => {
    await upsertLiveMatch(db, {
      scorerId: ids.Alex,
      clientKey: 'w-saved',
      players: { partner: { userId: ids.Bob }, opponent1: { userId: ids.Cara }, opponent2: { userId: ids.Dana } },
      state: STATE,
    });
    await db.execute({
      sql: `INSERT INTO matches (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by, client_id)
            VALUES ('Alex', 'Bob', 'Cara', 'Dana', 2, 0, ?, 'w-saved')`,
      args: [ids.Alex],
    });
    await expectError(
      await start(await post('/api/watch/live', 'Alex', startBody({ key: 'w-saved' }))),
      409,
      'Match already saved'
    );
    expect(await liveRows('Alex', 'w-saved')).toHaveLength(0);
  });

  it('still answers 409 and logs it when deleting the leftover live row fails (#205)', async () => {
    await upsertLiveMatch(db, {
      scorerId: ids.Alex,
      clientKey: 'w-saved-fail',
      players: { partner: { userId: ids.Bob }, opponent1: { userId: ids.Cara }, opponent2: { userId: ids.Dana } },
      state: STATE,
    });
    await db.execute({
      sql: `INSERT INTO matches (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by, client_id)
            VALUES ('Alex', 'Bob', 'Cara', 'Dana', 2, 0, ?, 'w-saved-fail')`,
      args: [ids.Alex],
    });

    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const original = db.execute.bind(db);
    vi.spyOn(db, 'execute').mockImplementation(async (stmt: InStatement) => {
      const sql = typeof stmt === 'string' ? stmt : stmt.sql;
      if (sql.startsWith('DELETE FROM live_matches WHERE scorer_id')) throw new Error('db down');
      return original(stmt);
    });
    await expectError(
      await start(await post('/api/watch/live', 'Alex', startBody({ key: 'w-saved-fail' }))),
      409,
      'Match already saved'
    );
    expect(error).toHaveBeenCalledWith('Failed to delete the live match of a saved match:', expect.any(Error));
    expect(error).not.toHaveBeenCalledWith('Failed to save live match:', expect.anything());
    vi.mocked(db.execute).mockRestore();
    // The delete failed, so the leftover row is still there.
    expect(await liveRows('Alex', 'w-saved-fail')).toHaveLength(1);
  });
});

describe('POST /api/watch/live/end', () => {
  it('returns 401 without a token', async () => {
    await expectError(await end(await post('/api/watch/live/end', null, { key: 'w-end' })), 401, 'Unauthorized');
  });

  it('ends a live match, and answers the same when it is already gone', async () => {
    await start(await post('/api/watch/live', 'Alex', startBody({ key: 'w-end' })));
    await start(
      await post(
        '/api/watch/live',
        'Bob',
        startBody({ key: 'w-end', players: { partner: { userId: ids.Alex }, opponent1: 'Guest 1', opponent2: 'Guest 2' } })
      )
    );
    expect(await liveRows('Alex', 'w-end')).toHaveLength(1);

    const res = await end(await post('/api/watch/live/end', 'Alex', { key: 'w-end' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(await liveRows('Alex', 'w-end')).toHaveLength(0);
    // Only the caller's own live match ends.
    expect(await liveRows('Bob', 'w-end')).toHaveLength(1);

    const again = await end(await post('/api/watch/live/end', 'Alex', { key: 'w-end' }));
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ ok: true });
  });

  it('refuses a bad body or key with 400', async () => {
    await expectError(await end(await post('/api/watch/live/end', 'Alex', '{')), 400, 'Invalid JSON body');
    await expectError(await end(await post('/api/watch/live/end', 'Alex', {})), 400, 'key is required');
    await expectError(await end(await post('/api/watch/live/end', 'Alex', { key: 7 })), 400, 'key must be a string');
    await expectError(
      await end(await post('/api/watch/live/end', 'Alex', { key: 'k'.repeat(65) })),
      400,
      'key must be 1 to 64 characters'
    );
  });
});

describe('POST /api/matches ends the live match', () => {
  function matchBody() {
    return {
      team1_player1: { userId: ids.Alex },
      team1_player2: { userId: ids.Bob },
      team2_player1: { userId: ids.Cara },
      team2_player2: { userId: ids.Dana },
      team1_sets: 2,
      team2_sets: 1,
    };
  }

  it('deletes the live row when the final match is submitted with its key', async () => {
    await start(await post('/api/watch/live', 'Alex', startBody({ key: 'w-final' })));
    await start(
      await post(
        '/api/watch/live',
        'Bob',
        startBody({ key: 'w-final', players: { partner: { userId: ids.Alex }, opponent1: 'Guest 1', opponent2: 'Guest 2' } })
      )
    );
    await start(await post('/api/watch/live', 'Alex', startBody({ key: 'w-other' })));

    const res = await submitMatch(await post('/api/matches', 'Alex', matchBody(), { 'idempotency-key': 'w-final' }));
    expect(res.status).toBe(201);
    expect(await liveRows('Alex', 'w-final')).toHaveLength(0);
    // Another user's live match with the same key and the caller's other one stay.
    expect(await liveRows('Bob', 'w-final')).toHaveLength(1);
    expect(await liveRows('Alex', 'w-other')).toHaveLength(1);
  });

  it('deletes a live row re-created before a retried submission', async () => {
    await upsertLiveMatch(db, {
      scorerId: ids.Alex,
      clientKey: 'w-final',
      players: { partner: { userId: ids.Bob }, opponent1: { userId: ids.Cara }, opponent2: { userId: ids.Dana } },
      state: STATE,
    });
    const res = await submitMatch(await post('/api/matches', 'Alex', matchBody(), { 'idempotency-key': 'w-final' }));
    expect(res.status).toBe(200);
    expect(await liveRows('Alex', 'w-final')).toHaveLength(0);
  });

  it('answers a retry with 200 and logs it when deleting the live row fails (#201)', async () => {
    const first = await submitMatch(await post('/api/matches', 'Alex', matchBody(), { 'idempotency-key': 'w-retry-fail' }));
    expect(first.status).toBe(201);
    const { id } = await first.json();

    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const original = db.execute.bind(db);
    vi.spyOn(db, 'execute').mockImplementation(async (stmt: InStatement) => {
      const sql = typeof stmt === 'string' ? stmt : stmt.sql;
      if (sql.startsWith('DELETE FROM live_matches WHERE scorer_id')) throw new Error('db down');
      return original(stmt);
    });
    const retry = await submitMatch(await post('/api/matches', 'Alex', matchBody(), { 'idempotency-key': 'w-retry-fail' }));
    expect(retry.status).toBe(200);
    expect((await retry.json()).id).toBe(id);
    expect(error).toHaveBeenCalledWith('Failed to delete the live match of a saved match:', expect.any(Error));
  });

  it('leaves no live row when the match is saved right before the live update writes (#201)', async () => {
    await start(await post('/api/watch/live', 'Alex', startBody({ key: 'w-race' })));
    expect(await liveRows('Alex', 'w-race')).toHaveLength(1);

    // The final match is saved after the live update has passed its checks,
    // just before it writes the live row. Before #201 the update checked for
    // a saved match in an earlier step and re-created the row here.
    const original = db.execute.bind(db);
    let saved: Response | null = null;
    vi.spyOn(db, 'execute').mockImplementation(async (stmt: InStatement) => {
      const sql = typeof stmt === 'string' ? stmt : stmt.sql;
      if (!saved && sql.startsWith('INSERT INTO live_matches')) {
        saved = await submitMatch(await post('/api/matches', 'Alex', matchBody(), { 'idempotency-key': 'w-race' }));
      }
      return original(stmt);
    });

    const update = await start(await post('/api/watch/live', 'Alex', startBody({ key: 'w-race' })));
    expect(saved).not.toBeNull();
    expect(saved!.status).toBe(201);
    await expectError(update, 409, 'Match already saved');
    expect(await liveRows('Alex', 'w-race')).toHaveLength(0);
  });

  it('leaves no live row when the match is saved right after the live update writes', async () => {
    const original = db.execute.bind(db);
    let saved: Response | null = null;
    vi.spyOn(db, 'execute').mockImplementation(async (stmt: InStatement) => {
      const sql = typeof stmt === 'string' ? stmt : stmt.sql;
      const res = await original(stmt);
      if (!saved && sql.startsWith('INSERT INTO live_matches')) {
        saved = await submitMatch(await post('/api/matches', 'Alex', matchBody(), { 'idempotency-key': 'w-race-after' }));
      }
      return res;
    });

    const update = await start(await post('/api/watch/live', 'Alex', startBody({ key: 'w-race-after' })));
    expect(update.status).toBe(200);
    expect(saved!.status).toBe(201);
    expect(await liveRows('Alex', 'w-race-after')).toHaveLength(0);
  });

  it('leaves live matches alone for a match without a key', async () => {
    const res = await submitMatch(await post('/api/matches', 'Alex', matchBody()));
    expect(res.status).toBe(201);
    expect(await liveRows('Alex', 'w-other')).toHaveLength(1);
  });
});

describe('database failures', () => {
  it('answer 500 without details', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(db, 'execute').mockRejectedValue(new Error('db down'));
    await expectError(
      await start(await post('/api/watch/live', 'Alex', startBody())),
      500,
      'Failed to save live match'
    );
    await expectError(
      await end(await post('/api/watch/live/end', 'Alex', { key: 'w-live-1' })),
      500,
      'Failed to end live match'
    );
    expect(error).toHaveBeenCalledWith('Failed to save live match:', expect.any(Error));
    expect(error).toHaveBeenCalledWith('Failed to end live match:', expect.any(Error));
  });
});

describe('stale live matches', () => {
  async function insertStale(key: string, now: number) {
    await upsertLiveMatch(
      db,
      {
        scorerId: ids.Eve,
        clientKey: key,
        players: { partner: { guestName: 'Guest 1' }, opponent1: { guestName: 'Guest 2' }, opponent2: { guestName: 'Guest 3' } },
        state: STATE,
      },
      now - LIVE_MATCH_STALE_MS - 1000
    );
  }

  it('are removed by the live endpoints at most once per interval', async () => {
    const now = Date.now() + 24 * 60 * 60 * 1000;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);

    await insertStale('w-stale-1', now);
    expect((await end(await post('/api/watch/live/end', 'Eve', { key: 'w-none' }))).status).toBe(200);
    expect(await liveRows('Eve', 'w-stale-1')).toHaveLength(0);

    // Within the interval no cleanup runs.
    await insertStale('w-stale-2', now);
    expect((await start(await post('/api/watch/live', 'Alex', startBody({ key: 'w-fresh' })))).status).toBe(200);
    expect(await liveRows('Eve', 'w-stale-2')).toHaveLength(1);

    vi.setSystemTime(now + STALE_CLEANUP_INTERVAL_MS);
    expect((await start(await post('/api/watch/live', 'Alex', startBody({ key: 'w-fresh' })))).status).toBe(200);
    expect(await liveRows('Eve', 'w-stale-2')).toHaveLength(0);
    expect(await liveRows('Alex', 'w-fresh')).toHaveLength(1);
  });

  it('never fail the request when the cleanup fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = { execute: () => Promise.reject(new Error('db down')) } as unknown as Client;
    await expect(cleanUpStaleLiveMatches(broken, Date.now() + 10 * 24 * 60 * 60 * 1000)).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith('Failed to delete stale live matches:', expect.any(Error));
  });
});
