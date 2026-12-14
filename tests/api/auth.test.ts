import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import type { Client, InStatement } from '@libsql/client';
import { freshDb } from '../helpers';
import { POST as register } from '@/app/api/auth/register/route';
import { POST as login } from '@/app/api/auth/login/route';
import { POST as logout } from '@/app/api/auth/logout/route';
import { verifyToken } from '@/lib/auth';
import { recordMatch } from '@/lib/matches';
import { guestEmailFor } from '@/lib/players';

// Register hashes passwords at bcrypt cost 12; at cost 4 the parallel
// registrations here stay well inside the timeout on a busy machine (#122).
// Hashes are still real bcrypt, so login and compare() work as usual.
vi.mock('bcryptjs', () => import('../fast-bcrypt'));

const TEST_SECRET = 'test-secret-0123456789abcdef0123456789';

let db: Client;

beforeAll(async () => {
  db = await freshDb();
});

beforeEach(() => {
  vi.stubEnv('JWT_SECRET', TEST_SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function post(path: string, body: unknown): NextRequest {
  return new NextRequest(`http://test${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function userRow(email: string) {
  const { rows } = await db.execute({
    sql: 'SELECT id, username, email, password, is_guest FROM users WHERE email = ?',
    args: [email],
  });
  return rows[0];
}

describe('POST /api/auth/register', () => {
  it('creates an account, returns a token and sets the session cookie', async () => {
    const res = await register(
      post('/api/auth/register', { username: 'Maria', email: 'maria@test.com', password: 'secret1' })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toMatchObject({
      message: 'Account created successfully',
      username: 'Maria',
      email: 'maria@test.com',
    });
    expect(typeof body.userId).toBe('number');
    expect(await verifyToken(body.token)).toMatchObject({
      userId: body.userId,
      username: 'Maria',
      email: 'maria@test.com',
    });

    const cookie = res.cookies.get('auth_token');
    expect(cookie?.value).toBe(body.token);
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.path).toBe('/');

    const row = await userRow('maria@test.com');
    expect(Number(row.id)).toBe(body.userId);
    expect(Number(row.is_guest)).toBe(0);
    expect(row.password).not.toBe('secret1');
    expect(await bcrypt.compare('secret1', String(row.password))).toBe(true);
  });

  describe('with an existing account', () => {
    beforeAll(async () => {
      await db.execute({
        sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, 0)`,
        args: ['Taken', 'taken', 'taken@test.com', await bcrypt.hash('secret1', 4)],
      });
      await db.execute({
        sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, 0)`,
        args: ['Émile', 'émile', 'emile@test.com', await bcrypt.hash('secret1', 4)],
      });
    });

    // SQLite LOWER() folds only ASCII, so this passed before #81.
    it('rejects a non-ASCII case variant of a username with the same 409', async () => {
      const res = await register(
        post('/api/auth/register', { username: 'émile', email: 'emile2@test.com', password: 'secret1' })
      );
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'Username or email already taken' });
      expect(await userRow('emile2@test.com')).toBeUndefined();
    });

    it('rejects a whitespace variant of a username with 409', async () => {
      const res = await register(
        post('/api/auth/register', { username: ' TAKEN ', email: 'spaced@test.com', password: 'secret1' })
      );
      expect(res.status).toBe(409);
      expect(await userRow('spaced@test.com')).toBeUndefined();
    });

    it('rejects a duplicate username (case-insensitive) with 409', async () => {
      const res = await register(
        post('/api/auth/register', { username: 'taken', email: 'fresh@test.com', password: 'secret1' })
      );
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'Username or email already taken' });
      expect(await userRow('fresh@test.com')).toBeUndefined();
    });

    it('rejects a duplicate email (case-insensitive) with 409', async () => {
      const res = await register(
        post('/api/auth/register', { username: 'Fresh', email: 'TAKEN@test.com', password: 'secret1' })
      );
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'Username or email already taken' });
      const { rows } = await db.execute({
        sql: 'SELECT id FROM users WHERE LOWER(username) = ?',
        args: ['fresh'],
      });
      expect(rows).toHaveLength(0);
    });
  });

  it.each([
    [{ email: 'a@test.com', password: 'secret1' }],
    [{ username: 'Ann', password: 'secret1' }],
    [{ username: 'Ann', email: 'a@test.com' }],
    [{ username: '', email: 'a@test.com', password: 'secret1' }],
  ])('rejects missing fields with 400 (%j)', async (input) => {
    const res = await register(post('/api/auth/register', input));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'All fields are required' });
  });

  it('rejects a password shorter than 6 characters with 400', async () => {
    const res = await register(
      post('/api/auth/register', { username: 'Ann', email: 'ann@test.com', password: '12345' })
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Password must be at least 6 characters' });
    expect(await userRow('ann@test.com')).toBeUndefined();
  });

  it('returns 400 for a body that is not JSON', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await register(post('/api/auth/register', 'not json'));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid JSON body' });
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it.each(['null', '"x"', '42', '[]'])(
    'returns 400 for a JSON body that is not an object (%s)',
    async (raw) => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const res = await register(post('/api/auth/register', raw));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'Invalid JSON body' });
      expect(errorSpy).not.toHaveBeenCalled();
    }
  );

  it.each([
    [{ username: 'u1', email: 'num@test.com', password: 123 }, 'password'],
    [{ username: 'u1', email: 'len@test.com', password: { length: 10 } }, 'password'],
    [{ username: 'u1', email: { x: 1 }, password: 'secret1' }, 'email'],
    [{ username: 42, email: 'name@test.com', password: 'secret1' }, 'username'],
    [{ username: 'u1', email: 'null@test.com', password: null }, 'password'],
  ])('returns 400 for a field that is not a string (%j)', async (input, field) => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await register(post('/api/auth/register', input));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: `${field} must be a string` });
    expect(errorSpy).not.toHaveBeenCalled();
    const { rows } = await db.execute({ sql: 'SELECT id FROM users WHERE username = ?', args: ['u1'] });
    expect(rows).toHaveLength(0);
  });

  it('returns 500 without creating an account when the production secret is missing', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('JWT_SECRET', undefined);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await register(
      post('/api/auth/register', { username: 'Prod', email: 'prod@test.com', password: 'secret1' })
    );
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal server error' });
    expect(await userRow('prod@test.com')).toBeUndefined();
  });

  it('claims an existing guest profile with the same username', async () => {
    const guest = await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, 1)`,
      args: ['Guesty', 'guesty', 'guest+guesty@players.local', 'x'],
    });
    const guestId = Number(guest.lastInsertRowid);

    const res = await register(
      post('/api/auth/register', { username: 'guesty', email: 'guesty@test.com', password: 'secret1' })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.userId).toBe(guestId);
    expect(body.username).toBe('guesty');

    const row = await userRow('guesty@test.com');
    expect(Number(row.id)).toBe(guestId);
    expect(row.username).toBe('guesty');
    expect(Number(row.is_guest)).toBe(0);
    expect(await userRow('guest+guesty@players.local')).toBeUndefined();
    const { rows } = await db.execute({ sql: 'SELECT username_key FROM users WHERE id = ?', args: [guestId] });
    expect(rows[0].username_key).toBe('guesty');
  });

  it("does not claim or count another account's guest with the same name (#155)", async () => {
    const owner = await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, 0)`,
      args: ['Watcher', 'watcher', 'watcher@test.com', 'x'],
    });
    const ownerId = Number(owner.lastInsertRowid);
    const guest = await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest, guest_owner_id)
            VALUES (?, ?, ?, ?, 1, ?)`,
      args: ['Guest 1', 'guest 1', `guest+${ownerId}+guest-1@players.local`, 'x', ownerId],
    });
    const guestId = Number(guest.lastInsertRowid);

    // Exactly the guest's name: a new account, the guest stays as it is.
    const res = await register(
      post('/api/auth/register', { username: 'Guest 1', email: 'guest1-person@test.com', password: 'secret1' })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.userId).not.toBe(guestId);
    expect(Number((await userRow('guest1-person@test.com')).is_guest)).toBe(0);
    const { rows } = await db.execute({
      sql: 'SELECT username, email, is_guest, guest_owner_id FROM users WHERE id = ?',
      args: [guestId],
    });
    expect(rows[0]).toMatchObject({
      username: 'Guest 1',
      email: `guest+${ownerId}+guest-1@players.local`,
      is_guest: 1,
      guest_owner_id: ownerId,
    });

    // The account now holds the name.
    const again = await register(
      post('/api/auth/register', { username: 'guest 1', email: 'guest1-other@test.com', password: 'secret1' })
    );
    expect(again.status).toBe(409);
  });

  it('refuses email addresses on the guest domain, in any case (#179)', async () => {
    const addUser = async (name: string) =>
      Number(
        (
          await db.execute({
            sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, 'x', 0)`,
            args: [name, name.toLowerCase(), `${name.toLowerCase()}@test.com`],
          })
        ).lastInsertRowid
      );
    const [victim, p2, p3] = [await addUser('Victim'), await addUser('Vp2'), await addUser('Vp3')];
    const squatted = guestEmailFor('Guest 1', victim);
    expect(squatted).toBe(`guest+${victim}+guest-1@players.local`);

    for (const email of [squatted, 'X@Players.Local', ' someone@PLAYERS.LOCAL ']) {
      const res = await register(post('/api/auth/register', { username: 'Squatter', email, password: 'secret1' }));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'Email addresses at players.local are reserved for guest players' });
    }
    expect((await db.execute({ sql: 'SELECT id FROM users WHERE username = ?', args: ['Squatter'] })).rows).toEqual([]);

    // A normal address still works, and a look-alike domain is not the guest one.
    const ok = await register(
      post('/api/auth/register', { username: 'Squatter', email: 'squatter@players.local.example', password: 'secret1' })
    );
    expect(ok.status).toBe(201);

    // The victim's "Guest 1" still records.
    const match = await recordMatch(
      db,
      {
        team1_player1: { userId: victim },
        team1_player2: 'Guest 1',
        team2_player1: { userId: p2 },
        team2_player2: { userId: p3 },
        team1Sets: 2,
        team2Sets: 0,
      },
      victim
    );
    expect(match.players[1].username).toBe('Guest 1');
    expect(await userRow(squatted)).toMatchObject({ username: 'Guest 1', is_guest: 1 });
  });

  it('refuses the name of a shared guest that several accounts played with (#155)', async () => {
    const ids: number[] = [];
    for (const name of ['Rec One', 'Rec Two', 'Rec Mate', 'Rec Opp']) {
      const res = await db.execute({
        sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, 'x', 0)`,
        args: [name, name.toLowerCase(), `${name.toLowerCase().replace(' ', '.')}@test.com`],
      });
      ids.push(Number(res.lastInsertRowid));
    }
    const [one, two, mate, opp] = ids;
    // A guest from before #155: no owner, recorded by two accounts.
    const guest = await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, 'x', 1)`,
      args: ['Shared Gee', 'shared gee', 'guest+shared-gee@players.local'],
    });
    const guestId = Number(guest.lastInsertRowid);
    for (const creator of [one, two]) {
      await recordMatch(
        db,
        {
          team1_player1: { userId: creator },
          team1_player2: { userId: guestId },
          team2_player1: { userId: mate },
          team2_player2: { userId: opp },
          team1Sets: 1,
          team2Sets: 0,
        },
        creator
      );
    }

    const res = await register(
      post('/api/auth/register', { username: 'shared gee', email: 'sharedgee@test.com', password: 'secret1' })
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/guest player that several accounts have played with/);
    expect(await userRow('guest+shared-gee@players.local')).toMatchObject({ id: guestId, is_guest: 1 });
    expect(await userRow('sharedgee@test.com')).toBeUndefined();

    // A guest only one account played with is still claimed (#87).
    const single = await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, 'x', 1)`,
      args: ['Solo Gee', 'solo gee', 'guest+solo-gee@players.local'],
    });
    const singleId = Number(single.lastInsertRowid);
    for (let i = 0; i < 2; i++) {
      await recordMatch(
        db,
        {
          team1_player1: { userId: one },
          team1_player2: { userId: singleId },
          team2_player1: { userId: mate },
          team2_player2: { userId: opp },
          team1Sets: 1,
          team2Sets: 0,
        },
        one
      );
    }
    const claim = await register(
      post('/api/auth/register', { username: 'Solo Gee', email: 'sologee@test.com', password: 'secret1' })
    );
    expect(claim.status).toBe(201);
    expect((await claim.json()).userId).toBe(singleId);
  });

  it('returns 409 when the guest becomes shared between the check and the claim', async () => {
    const guest = await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, 'x', 1)`,
      args: ['Racy Gee', 'racy gee', 'guest+racy-gee@players.local'],
    });
    const guestId = Number(guest.lastInsertRowid);
    const original = db.execute.bind(db);
    vi.spyOn(db, 'execute').mockImplementation(async (stmt: InStatement) => {
      const sql = typeof stmt === 'string' ? stmt : stmt.sql;
      if (sql.startsWith('UPDATE users SET username')) {
        // Two accounts record matches with the guest in the meantime.
        const ids: number[] = [];
        for (let i = 0; i < 4; i++) {
          const r = await original({
            sql: `INSERT INTO users (username, username_key, email, password) VALUES (?, ?, ?, 'x')`,
            args: [`Racer ${i}`, `racer ${i}`, `racer${i}@test.com`],
          });
          ids.push(Number(r.lastInsertRowid));
        }
        for (const creator of [ids[0], ids[1]]) {
          const m = await original({
            sql: `INSERT INTO matches (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by)
                  VALUES ('a', 'b', 'c', 'd', 1, 0, ?)`,
            args: [creator],
          });
          await original({
            sql: `INSERT INTO match_players (match_id, user_id, team, position) VALUES (?, ?, 1, 1)`,
            args: [Number(m.lastInsertRowid), guestId],
          });
        }
      }
      return original(stmt);
    });
    const res = await register(
      post('/api/auth/register', { username: 'Racy Gee', email: 'racygee@test.com', password: 'secret1' })
    );
    expect(res.status).toBe(409);
    vi.restoreAllMocks();
    expect(await userRow('guest+racy-gee@players.local')).toMatchObject({ id: guestId, is_guest: 1 });
  });

  it('lets only one of two simultaneous registrations claim the same guest', async () => {
    const guest = await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, 1)`,
      args: ['Twin', 'twin', 'guest+twin@players.local', 'x'],
    });
    const guestId = Number(guest.lastInsertRowid);

    const attempts = [
      { username: 'Twin', email: 'twin1@test.com', password: 'secret-one' },
      { username: 'twin', email: 'twin2@test.com', password: 'secret-two' },
    ];
    const responses = await Promise.all(attempts.map((a) => register(post('/api/auth/register', a))));

    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    const winner = responses.findIndex((r) => r.status === 201);
    const loser = 1 - winner;
    expect(await responses[loser].json()).toEqual({ error: 'Username or email already taken' });
    expect((await responses[winner].json()).userId).toBe(guestId);

    // The account the winner created keeps the winner's email and password.
    const { rows } = await db.execute({
      sql: 'SELECT email, password, is_guest FROM users WHERE id = ?',
      args: [guestId],
    });
    expect(rows[0].email).toBe(attempts[winner].email);
    expect(Number(rows[0].is_guest)).toBe(0);
    expect(await bcrypt.compare(attempts[winner].password, String(rows[0].password))).toBe(true);
    expect(await userRow(attempts[loser].email)).toBeUndefined();
  });

  it('returns 409 when the guest is claimed between the check and the update', async () => {
    const guest = await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, 1)`,
      args: ['Late', 'late', 'guest+late@players.local', 'x'],
    });
    const guestId = Number(guest.lastInsertRowid);
    // Another registration claimed the guest after this one checked it.
    const execute = db.execute.bind(db);
    vi.spyOn(db, 'execute').mockImplementation((async (stmt: InStatement) => {
      const sql = typeof stmt === 'string' ? stmt : stmt.sql;
      if (sql.startsWith('UPDATE users SET username')) {
        await execute({
          sql: `UPDATE users SET email = ?, password = ?, is_guest = 0 WHERE id = ?`,
          args: ['late@test.com', 'first-hash', guestId],
        });
      }
      return execute(stmt);
    }) as Client['execute']);

    const res = await register(
      post('/api/auth/register', { username: 'late', email: 'late2@test.com', password: 'secret1' })
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'Username or email already taken' });
    const row = await userRow('late@test.com');
    expect(Number(row.id)).toBe(guestId);
    expect(row.password).toBe('first-hash');
    expect(await userRow('late2@test.com')).toBeUndefined();
  });

  it('stores the Unicode-aware name key of a new account', async () => {
    const res = await register(
      post('/api/auth/register', { username: 'ZOË  Lee', email: 'zoe@test.com', password: 'secret1' })
    );
    expect(res.status).toBe(201);
    const { rows } = await db.execute({
      sql: 'SELECT username, username_key FROM users WHERE email = ?',
      args: ['zoe@test.com'],
    });
    // Stored normalised, like a player name: inner whitespace collapsed.
    expect(rows[0]).toMatchObject({ username: 'ZOË Lee', username_key: 'zoë lee' });
  });

  it('trims the username and stores the trimmed name', async () => {
    const res = await register(
      post('/api/auth/register', { username: '  Ana  ', email: 'ana@test.com', password: 'secret1' })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.username).toBe('Ana');
    expect((await verifyToken(body.token))?.username).toBe('Ana');
    const row = await userRow('ana@test.com');
    expect(row.username).toBe('Ana');
  });

  it.each([
    ['   ', 'Username must be at least 2 characters'],
    ['A', 'Username must be at least 2 characters'],
    ['  B  ', 'Username must be at least 2 characters'],
    ['x'.repeat(41), 'Username must be at most 40 characters'],
  ])('rejects an invalid username with 400 (%j)', async (username, error) => {
    const email = `invalid-${username.trim().length}@test.com`;
    const res = await register(post('/api/auth/register', { username, email, password: 'secret1' }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
    expect(await userRow(email)).toBeUndefined();
  });

  it.each([
    ['\u200B\u200B', 'zwsp'],
    ['\u200C\u200D\u2060', 'joiners'],
    [' \u200B A \u200B ', 'one-visible'],
    ['\u{1F600}', 'one-emoji'],
    ['e\u0301', 'nfd-accent'],
    ['\u2800\u2800', 'braille-blank'],
  ])('rejects a username without 2 visible characters (%j) (#91)', async (username, tag) => {
    const email = `invisible-${tag}@test.com`;
    const res = await register(post('/api/auth/register', { username, email, password: 'secret1' }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Username must be at least 2 characters' });
    expect(await userRow(email)).toBeUndefined();
  });

  it('accepts a non-ASCII username such as Zoë (ZOË Lee is covered above)', async () => {
    const res = await register(
      post('/api/auth/register', { username: 'Zoë', email: 'zoe.diaeresis@test.com', password: 'secret1' })
    );
    expect(res.status).toBe(201);
    expect((await userRow('zoe.diaeresis@test.com')).username).toBe('Zoë');
  });

  it('counts username length in graphemes (#108)', async () => {
    const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
    for (const [username, tag] of [['\u674E\u660E', 'cjk'], [family.repeat(40), 'family40']]) {
      const email = `grapheme-${tag}@test.com`;
      const res = await register(post('/api/auth/register', { username, email, password: 'secret1' }));
      expect(res.status).toBe(201);
      expect((await userRow(email)).username).toBe(username);
    }
    const res = await register(
      post('/api/auth/register', { username: family.repeat(41), email: 'grapheme-family41@test.com', password: 'secret1' })
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Username must be at most 40 characters' });
    for (const [username, tag] of [[`A${'\u200B'.repeat(10000)}B`, 'zwsp-pad'], [`A${'\u0301'.repeat(10000)}B`, 'mark-pad']]) {
      const email = `grapheme-${tag}@test.com`;
      const padded = await register(post('/api/auth/register', { username, email, password: 'secret1' }));
      expect(padded.status).toBe(400);
      expect(await padded.json()).toEqual({ error: 'Username must be at most 40 characters' });
      expect(await userRow(email)).toBeUndefined();
    }
  });

  it('accepts usernames of exactly 2 and 40 characters', async () => {
    for (const username of ['Bo', 'y'.repeat(40)]) {
      const email = `len${username.length}@test.com`;
      const res = await register(post('/api/auth/register', { username, email, password: 'secret1' }));
      expect(res.status).toBe(201);
      expect((await userRow(email)).username).toBe(username);
    }
  });

  it('claims the lowest-id guest when several guests share the name key', async () => {
    const first = await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, 1)`,
      args: ['Ödön', 'ödön', 'guest+odon1@players.local', 'x'],
    });
    await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, 1)`,
      args: ['ödön', 'ödön', 'guest+odon2@players.local', 'x'],
    });
    const res = await register(
      post('/api/auth/register', { username: 'ÖDÖN', email: 'odon@test.com', password: 'secret1' })
    );
    expect(res.status).toBe(201);
    expect((await res.json()).userId).toBe(Number(first.lastInsertRowid));
  });

  it('rejects a name when a full account shares its key, even if a guest with a lower id does too', async () => {
    await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, 1)`,
      args: ['Åsa', 'åsa', 'guest+asa@players.local', 'x'],
    });
    await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, 0)`,
      args: ['ÅSA', 'åsa', 'asa@test.com', 'x'],
    });
    const res = await register(
      post('/api/auth/register', { username: 'åsa', email: 'asa2@test.com', password: 'secret1' })
    );
    expect(res.status).toBe(409);
    expect(await userRow('asa2@test.com')).toBeUndefined();
    const guest = await userRow('guest+asa@players.local');
    expect(Number(guest.is_guest)).toBe(1);
  });

  it('returns 409 when another account takes the name key between the check and the insert', async () => {
    // The account that wins the race; created here so the test does not
    // depend on users other tests insert (it must pass in any order).
    await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, 0)`,
      args: ['Keyracer', 'keyracer', 'keyracer@test.com', await bcrypt.hash('secret1', 4)],
    });
    const execute = db.execute.bind(db);
    vi.spyOn(db, 'execute').mockImplementation(((stmt: InStatement) => {
      const sql = typeof stmt === 'string' ? stmt : stmt.sql;
      if (sql.startsWith('SELECT id, COALESCE(is_guest, 0) as is_guest FROM users WHERE username_key')) {
        // Pretend the name was still free when checked; 'Keyracer' exists.
        return execute({ sql: 'SELECT id, is_guest FROM users WHERE 0', args: [] });
      }
      return execute(stmt);
    }) as Client['execute']);
    const res = await register(
      post('/api/auth/register', { username: 'kEyRaCeR', email: 'race@test.com', password: 'secret1' })
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'Username or email already taken' });
    expect(await userRow('race@test.com')).toBeUndefined();
  });

  async function emailCount(email: string) {
    const { rows } = await db.execute({
      sql: 'SELECT COUNT(*) AS n FROM users WHERE LOWER(email) = LOWER(?)',
      args: [email],
    });
    return Number(rows[0].n);
  }

  it.each([
    ['the same email', 'same@race.test', 'same@race.test'],
    ['emails that differ only in case', 'case@race.test', 'CASE@Race.test'],
  ])('lets only one of two simultaneous registrations with %s succeed', async (_label, first, second) => {
    const attempts = [
      { username: `Racer ${first}`, email: first, password: 'secret-one' },
      { username: `Rival ${first}`, email: second, password: 'secret-two' },
    ];
    const responses = await Promise.all(attempts.map((a) => register(post('/api/auth/register', a))));

    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    const loser = responses.findIndex((r) => r.status === 409);
    expect(await responses[loser].json()).toEqual({ error: 'Username or email already taken' });
    expect(await emailCount(first)).toBe(1);
  });

  it('lets only one of a guest claim and a new account with the same email (any case) succeed', async () => {
    const guest = await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, 1)`,
      args: ['Claimer', 'claimer', 'guest+claimer@players.local', 'x'],
    });
    const guestId = Number(guest.lastInsertRowid);

    const attempts = [
      { username: 'claimer', email: 'shared@race.test', password: 'secret-one' },
      { username: 'Newcomer', email: 'SHARED@race.test', password: 'secret-two' },
    ];
    const responses = await Promise.all(attempts.map((a) => register(post('/api/auth/register', a))));

    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await emailCount('shared@race.test')).toBe(1);
    const winner = responses.findIndex((r) => r.status === 201);
    if (winner === 0) {
      expect((await responses[0].json()).userId).toBe(guestId);
    } else {
      // The guest the loser tried to claim is left untouched.
      const row = await userRow('guest+claimer@players.local');
      expect(Number(row.id)).toBe(guestId);
      expect(Number(row.is_guest)).toBe(1);
    }
  });

  it('returns 409 when another account takes the email between the check and the guest claim', async () => {
    const guest = await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, 1)`,
      args: ['Slowpoke', 'slowpoke', 'guest+slowpoke@players.local', 'x'],
    });
    const guestId = Number(guest.lastInsertRowid);
    // Another registration took the email (in another case) after this one checked it.
    const execute = db.execute.bind(db);
    vi.spyOn(db, 'execute').mockImplementation((async (stmt: InStatement) => {
      const sql = typeof stmt === 'string' ? stmt : stmt.sql;
      if (sql.startsWith('UPDATE users SET username')) {
        await execute({
          sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, 0)`,
          args: ['Quick', 'quick', 'Slow@Race.test', 'first-hash'],
        });
      }
      return execute(stmt);
    }) as Client['execute']);

    const res = await register(
      post('/api/auth/register', { username: 'slowpoke', email: 'slow@race.test', password: 'secret1' })
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'Username or email already taken' });
    expect(await emailCount('slow@race.test')).toBe(1);
    const row = await userRow('guest+slowpoke@players.local');
    expect(Number(row.id)).toBe(guestId);
    expect(Number(row.is_guest)).toBe(1);
  });
});

describe('POST /api/auth/login', () => {
  beforeAll(async () => {
    vi.stubEnv('JWT_SECRET', TEST_SECRET);
    const res = await register(
      post('/api/auth/register', { username: 'Lena', email: 'lena@test.com', password: 'password1' })
    );
    expect(res.status).toBe(201);
    await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, 1)`,
      args: ['GuestOnly', 'guestonly', 'guest+guestonly@players.local', await bcrypt.hash('whatever', 4)],
    });
    vi.unstubAllEnvs();
  });

  it('logs in with the right password, returns a token and sets the cookie', async () => {
    const res = await login(post('/api/auth/login', { email: 'lena@test.com', password: 'password1' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ message: 'Logged in', username: 'Lena', email: 'lena@test.com' });
    expect(await verifyToken(body.token)).toMatchObject({
      userId: body.userId,
      username: 'Lena',
      email: 'lena@test.com',
    });
    const cookie = res.cookies.get('auth_token');
    expect(cookie?.value).toBe(body.token);
    expect(cookie?.httpOnly).toBe(true);
  });

  it('matches the email case-insensitively (registered mixed case, login lower case)', async () => {
    const reg = await register(
      post('/api/auth/register', { username: 'SofiaCase', email: 'Sofia@Test.com', password: 'password1' })
    );
    expect(reg.status).toBe(201);
    const { userId } = await reg.json();

    const res = await login(post('/api/auth/login', { email: 'sofia@test.com', password: 'password1' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ message: 'Logged in', userId, username: 'SofiaCase', email: 'Sofia@Test.com' });
    expect(await verifyToken(body.token)).toMatchObject({ userId, email: 'Sofia@Test.com' });
    expect(res.cookies.get('auth_token')?.value).toBe(body.token);
  });

  it('matches the email case-insensitively (registered lower case, login mixed case)', async () => {
    const res = await login(post('/api/auth/login', { email: 'LENA@Test.com', password: 'password1' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ message: 'Logged in', username: 'Lena', email: 'lena@test.com' });
    expect(res.cookies.get('auth_token')?.value).toBe(body.token);
  });

  describe('with legacy rows whose emails differ only by case', () => {
    let olderId: number;
    let newerId: number;

    beforeAll(async () => {
      const older = await db.execute({
        sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, 0)`,
        args: ['DupOlder', 'dupolder', 'Dup@test.com', await bcrypt.hash('older-pass', 4)],
      });
      const newer = await db.execute({
        sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, 0)`,
        args: ['DupNewer', 'dupnewer', 'dup@test.com', await bcrypt.hash('newer-pass', 4)],
      });
      olderId = Number(older.lastInsertRowid);
      newerId = Number(newer.lastInsertRowid);
    });

    it('prefers the row with the exact spelling', async () => {
      const res = await login(post('/api/auth/login', { email: 'dup@test.com', password: 'newer-pass' }));
      expect(res.status).toBe(200);
      expect((await res.json()).userId).toBe(newerId);

      const res2 = await login(post('/api/auth/login', { email: 'Dup@test.com', password: 'older-pass' }));
      expect(res2.status).toBe(200);
      expect((await res2.json()).userId).toBe(olderId);
    });

    it('falls back to the oldest row when no spelling matches exactly', async () => {
      const res = await login(post('/api/auth/login', { email: 'DUP@TEST.COM', password: 'older-pass' }));
      expect(res.status).toBe(200);
      expect((await res.json()).userId).toBe(olderId);

      const res2 = await login(post('/api/auth/login', { email: 'DUP@TEST.COM', password: 'newer-pass' }));
      expect(res2.status).toBe(401);
      expect(await res2.json()).toEqual({ error: 'Invalid email or password' });
    });

    it('prefers a full account over a guest profile when no spelling matches exactly', async () => {
      await db.execute({
        sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, 1)`,
        args: ['MixGuest', 'mixguest', 'Mix@test.com', await bcrypt.hash('mix-pass', 4)],
      });
      const full = await db.execute({
        sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, 0)`,
        args: ['MixFull', 'mixfull', 'mix@test.com', await bcrypt.hash('mix-pass', 4)],
      });
      const res = await login(post('/api/auth/login', { email: 'MIX@test.com', password: 'mix-pass' }));
      expect(res.status).toBe(200);
      expect((await res.json()).userId).toBe(Number(full.lastInsertRowid));
    });
  });

  it('rejects a wrong password with 401', async () => {
    const res = await login(post('/api/auth/login', { email: 'lena@test.com', password: 'wrong-pass' }));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Invalid email or password' });
    expect(res.cookies.get('auth_token')).toBeUndefined();
  });

  it('rejects an unknown user with 401', async () => {
    const res = await login(post('/api/auth/login', { email: 'nobody@test.com', password: 'password1' }));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Invalid email or password' });
  });

  it('rejects a guest profile with 403', async () => {
    const res = await login(
      post('/api/auth/login', { email: 'guest+guestonly@players.local', password: 'whatever' })
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/guest player profile/);
  });

  it.each([[{ email: 'lena@test.com' }], [{ password: 'password1' }], [{}]])(
    'rejects missing credentials with 400 (%j)',
    async (input) => {
      const res = await login(post('/api/auth/login', input));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'Email and password are required' });
    }
  );

  it.each(['not json', '{'])('returns 400 for a body that is not JSON (%j)', async (raw) => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await login(post('/api/auth/login', raw));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid JSON body' });
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it.each(['null', '"x"', '42', '[]'])(
    'returns 400 for a JSON body that is not an object (%s)',
    async (raw) => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const res = await login(post('/api/auth/login', raw));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'Invalid JSON body' });
      expect(errorSpy).not.toHaveBeenCalled();
    }
  );

  it.each([
    [{ email: { x: 1 }, password: 'password1' }, 'email'],
    [{ email: 'lena@test.com', password: 123 }, 'password'],
    [{ email: 'lena@test.com', password: { length: 10 } }, 'password'],
    [{ email: 42, password: 'password1' }, 'email'],
  ])('returns 400 for a field that is not a string (%j)', async (input, field) => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await login(post('/api/auth/login', input));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: `${field} must be a string` });
    expect(res.cookies.get('auth_token')).toBeUndefined();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('still returns 500 for an unexpected server error', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(bcrypt, 'compare').mockRejectedValue(new Error('boom') as never);
    const res = await login(post('/api/auth/login', { email: 'lena@test.com', password: 'password1' }));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal server error' });
    expect(errorSpy).toHaveBeenCalled();
  });
});

describe('POST /api/auth/logout', () => {
  it('clears the auth_token cookie', async () => {
    const res = await logout();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ message: 'Logged out' });
    const cookie = res.cookies.get('auth_token');
    expect(cookie?.value).toBe('');
    const header = res.headers.get('set-cookie') ?? '';
    expect(header).toMatch(/auth_token=;/);
    expect(header).toMatch(/Expires=Thu, 01 Jan 1970|Max-Age=0/i);
  });
});
