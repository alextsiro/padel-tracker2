import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClient, type Client, type InStatement } from '@libsql/client';
import { freshDb } from '../helpers';
import {
  deleteMatch,
  findMatchByClientId,
  MatchInputError,
  MAX_CLIENT_ID_LENGTH,
  parseClientId,
  submitMatch,
  type MatchInput,
} from '@/lib/matches';
import { legacyNameKey } from '@/lib/players';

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

beforeAll(async () => {
  db = await freshDb();
  for (const name of ['Alex', 'Bob', 'Cara', 'Dana']) ids[name] = await addUser(name);
});

beforeEach(async () => {
  await db.batch(['DELETE FROM match_players', 'DELETE FROM matches'], 'write');
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('parseClientId', () => {
  it('returns null when no key is given', () => {
    expect(parseClientId(null, {})).toEqual({ ok: true, clientId: null });
    expect(parseClientId(null, { client_id: null })).toEqual({ ok: true, clientId: null });
    expect(parseClientId(null, null)).toEqual({ ok: true, clientId: null });
  });

  it('reads the header or the body field', () => {
    expect(parseClientId('abc-1', {})).toEqual({ ok: true, clientId: 'abc-1' });
    expect(parseClientId(null, { client_id: 'abc-2' })).toEqual({ ok: true, clientId: 'abc-2' });
    expect(parseClientId('same', { client_id: 'same' })).toEqual({ ok: true, clientId: 'same' });
  });

  it('accepts exactly 64 characters, counting code points', () => {
    expect(parseClientId('k'.repeat(MAX_CLIENT_ID_LENGTH), {})).toEqual({ ok: true, clientId: 'k'.repeat(64) });
    const emoji = '😀'.repeat(MAX_CLIENT_ID_LENGTH);
    expect(parseClientId(null, { client_id: emoji })).toEqual({ ok: true, clientId: emoji });
  });

  it.each([
    ['k'.repeat(65), {}, 'Idempotency key must be 1 to 64 characters'],
    [null, { client_id: 'k'.repeat(65) }, 'Idempotency key must be 1 to 64 characters'],
    ['', {}, 'Idempotency key must be 1 to 64 characters'],
    [null, { client_id: '' }, 'Idempotency key must be 1 to 64 characters'],
    [null, { client_id: 42 }, 'client_id must be a string'],
    [null, { client_id: { a: 1 } }, 'client_id must be a string'],
    ['one', { client_id: 'two' }, 'Idempotency-Key and client_id must match'],
  ])('rejects header %j with body %j', (header, body, error) => {
    expect(parseClientId(header, body)).toEqual({ ok: false, error });
  });
});

describe('submitMatch', () => {
  it('records a new match every time without a key, as before', async () => {
    const first = await submitMatch(db, input(), ids.Alex, null);
    const second = await submitMatch(db, input(), ids.Alex, null);
    expect(first.created).toBe(true);
    expect(second.created).toBe(true);
    expect(second.match.matchId).not.toBe(first.match.matchId);
    expect(await count('matches')).toBe(2);
    const { rows } = await db.execute('SELECT client_id FROM matches');
    expect(rows.map((r) => r.client_id)).toEqual([null, null]);
  });

  it('returns the original match for a repeat with the same key from the same user', async () => {
    const first = await submitMatch(db, input(), ids.Alex, 'key-1');
    // The retry's body is ignored: the original match comes back unchanged.
    const again = await submitMatch(db, input({ team1Sets: 0, team2Sets: 2 }), ids.Alex, 'key-1');
    expect(first.created).toBe(true);
    expect(again).toEqual({ match: first.match, created: false });
    expect(first.match.players.map((p) => p.username)).toEqual(['Alex', 'Bob', 'Cara', 'Dana']);
    expect(await count('matches')).toBe(1);
    expect(await count('match_players')).toBe(4);
    const { rows } = await db.execute('SELECT team1_sets, team2_sets FROM matches');
    expect([Number(rows[0].team1_sets), Number(rows[0].team2_sets)]).toEqual([2, 1]);
  });

  it('records two matches for two different keys', async () => {
    const a = await submitMatch(db, input(), ids.Alex, 'key-a');
    const b = await submitMatch(db, input(), ids.Alex, 'key-b');
    expect([a.created, b.created]).toEqual([true, true]);
    expect(b.match.matchId).not.toBe(a.match.matchId);
    expect(await count('matches')).toBe(2);
  });

  it('records a separate match for the same key from another user', async () => {
    const mine = await submitMatch(db, input(), ids.Alex, 'shared');
    const theirs = await submitMatch(db, input(), ids.Bob, 'shared');
    expect(theirs.created).toBe(true);
    expect(theirs.match.matchId).not.toBe(mine.match.matchId);
    expect(await count('matches')).toBe(2);
    expect((await findMatchByClientId(db, ids.Bob, 'shared'))?.matchId).toBe(theirs.match.matchId);
  });

  it('records one match for two concurrent submissions with the same key', async () => {
    const results = await Promise.all([
      submitMatch(db, input(), ids.Alex, 'race'),
      submitMatch(db, input(), ids.Alex, 'race'),
    ]);
    expect(results.map((r) => r.created).sort()).toEqual([false, true]);
    expect(results[0].match).toEqual(results[1].match);
    expect(await count('matches')).toBe(1);
    expect(await count('match_players')).toBe(4);
  });

  it('records one match for concurrent submissions over two connections, new guests included', async () => {
    const { rows } = await db.execute('PRAGMA database_list');
    const other = createClient({ url: `file:${String(rows[0].file)}` });
    const usersBefore = await count('users');
    try {
      const guest = input({ team2_player2: 'Race Guest' });
      const results = await Promise.all([
        submitMatch(db, guest, ids.Alex, 'race-2'),
        submitMatch(other, guest, ids.Alex, 'race-2'),
        submitMatch(db, guest, ids.Alex, 'race-2'),
      ]);
      expect(results.filter((r) => r.created)).toHaveLength(1);
      expect(new Set(results.map((r) => r.match.matchId)).size).toBe(1);
    } finally {
      other.close();
    }
    expect(await count('matches')).toBe(1);
    expect(await count('users')).toBe(usersBefore + 1);
  });

  it('returns the winner when the unique index rejects a submission that lost the race', async () => {
    const winner = await submitMatch(db, input(), ids.Alex, 'lost-race');
    // Simulate the race: the first lookup runs before the winner commits.
    let hidden = false;
    const racing = {
      execute: vi.fn(async (stmt: InStatement) => {
        if (!hidden && typeof stmt !== 'string' && stmt.sql.includes('m.client_id = ?')) {
          hidden = true;
          return { rows: [] };
        }
        return db.execute(stmt);
      }),
      batch: vi.fn((stmts: InStatement[], mode: 'write') => db.batch(stmts, mode)),
    } as unknown as Client;

    const loser = await submitMatch(racing, input({ team2_player2: 'Late Guest' }), ids.Alex, 'lost-race');
    expect(loser).toEqual({ match: winner.match, created: false });
    expect(racing.batch).toHaveBeenCalledTimes(1);
    expect(await count('matches')).toBe(1);
    // The losing batch rolled back its guest too.
    const { rows } = await db.execute(`SELECT COUNT(*) AS n FROM users WHERE username = 'Late Guest'`);
    expect(Number(rows[0].n)).toBe(0);
  });

  it('rethrows a database error when no match has the key', async () => {
    const failing = {
      execute: (stmt: InStatement) => db.execute(stmt),
      batch: vi.fn(async () => {
        throw new Error('disk full');
      }),
    } as unknown as Client;
    await expect(submitMatch(failing, input(), ids.Alex, 'k')).rejects.toThrow('disk full');
    await expect(submitMatch(failing, input(), ids.Alex, null)).rejects.toThrow('disk full');
  });

  it('rethrows input errors with a key', async () => {
    await expect(
      submitMatch(db, input({ team1_player2: { userId: ids.Alex } }), ids.Alex, 'bad')
    ).rejects.toThrow(MatchInputError);
    expect(await count('matches')).toBe(0);
  });

  it('records a new match when the original was deleted', async () => {
    const first = await submitMatch(db, input(), ids.Alex, 'gone');
    await deleteMatch(db, first.match.matchId, ids.Alex);
    const again = await submitMatch(db, input(), ids.Alex, 'gone');
    expect(again.created).toBe(true);
    expect(again.match.matchId).not.toBe(first.match.matchId);
  });
});
