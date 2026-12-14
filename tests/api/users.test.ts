import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { Client } from '@libsql/client';
import { freshDb } from '../helpers';
import { GET, POST } from '@/app/api/users/route';
import { signToken } from '@/lib/auth';
import { guestEmailFor, legacyNameKey } from '@/lib/players';

const TEST_SECRET = 'test-secret-0123456789abcdef0123456789';
const FILLER_COUNT = 55;

let db: Client;
let token: string;

async function addUser(username: string, isGuest = 0): Promise<void> {
  const slug = username.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  await db.execute({
    sql: 'INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, ?)',
    args: [username, legacyNameKey(username), `${slug}@test.com`, 'hashed-password-value', isGuest],
  });
}

beforeAll(async () => {
  db = await freshDb();
  await addUser('Alex');
  await addUser('Alexandra');
  await addUser('Malex');
  await addUser('Guest Gary', 1);
  for (let i = 0; i < FILLER_COUNT; i++) {
    await addUser(`Zed ${String(i).padStart(2, '0')}`);
  }
});

beforeEach(async () => {
  vi.stubEnv('JWT_SECRET', TEST_SECRET);
  token = await signToken({ userId: 1, username: 'Alex', email: 'alex@test.com' });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function get(query = '', headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(`http://test/api/users${query}`, { headers });
}

function authed(query = ''): NextRequest {
  return get(query, { authorization: `Bearer ${token}` });
}

function post(body: unknown, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest('http://test/api/users', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

function authedPost(body: unknown): NextRequest {
  return post(body, { authorization: `Bearer ${token}` });
}

function authedRawPost(raw: string): NextRequest {
  return new NextRequest('http://test/api/users', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: raw,
  });
}

type UserOut = { id: number; username: string; is_guest: boolean };

async function users(res: Response): Promise<UserOut[]> {
  const body = (await res.json()) as { users: UserOut[] };
  return body.users;
}

describe('GET /api/users', () => {
  it('returns 401 without a session', async () => {
    const res = await GET(get('?q=alex'));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
  });

  it('returns 401 for an invalid token', async () => {
    const res = await GET(get('?q=alex', { authorization: 'Bearer not-a-token' }));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Invalid token' });
  });

  it('accepts the auth_token cookie', async () => {
    const res = await GET(get('?q=alex', { cookie: `auth_token=${token}` }));
    expect(res.status).toBe(200);
    expect((await users(res)).length).toBeGreaterThan(0);
  });

  it('searches case-insensitively, exact match first, then prefix, then substring', async () => {
    const res = await GET(authed('?q=ALEX'));
    expect(res.status).toBe(200);
    expect((await users(res)).map((u) => u.username)).toEqual(['Alex', 'Alexandra', 'Malex']);
  });

  it('normalises whitespace in the query', async () => {
    const res = await GET(authed('?q=%20%20guest%20%20%20gary%20'));
    const list = await users(res);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ username: 'Guest Gary', is_guest: true });
  });

  it('returns is_guest as a boolean', async () => {
    const list = await users(await GET(authed('?q=alex')));
    expect(list.every((u) => u.is_guest === false)).toBe(true);
    expect(list.every((u) => typeof u.id === 'number')).toBe(true);
  });

  it('returns an empty list when nothing matches', async () => {
    const res = await GET(authed('?q=nobody-here'));
    expect(res.status).toBe(200);
    expect(await users(res)).toEqual([]);
  });

  it('lists users alphabetically up to the default limit of 20 for an empty query', async () => {
    const list = await users(await GET(authed('?q=')));
    expect(list).toHaveLength(20);
    expect(list.slice(0, 4).map((u) => u.username)).toEqual([
      'Alex',
      'Alexandra',
      'Guest Gary',
      'Malex',
    ]);
  });

  it('treats a missing q like an empty query', async () => {
    const list = await users(await GET(authed()));
    expect(list).toHaveLength(20);
    expect(list[0].username).toBe('Alex');
  });

  it('treats a whitespace-only query like an empty query', async () => {
    const list = await users(await GET(authed('?q=%20%20%20')));
    expect(list).toHaveLength(20);
  });

  it('honours a limit inside the allowed range', async () => {
    expect(await users(await GET(authed('?limit=3')))).toHaveLength(3);
    expect(await users(await GET(authed('?q=zed&limit=5')))).toHaveLength(5);
  });

  it('clamps a limit above 50 to 50', async () => {
    expect(await users(await GET(authed('?limit=500')))).toHaveLength(50);
    expect(await users(await GET(authed('?q=zed&limit=500')))).toHaveLength(50);
  });

  it('clamps a zero or negative limit to 1', async () => {
    expect(await users(await GET(authed('?limit=0')))).toHaveLength(1);
    expect(await users(await GET(authed('?limit=-5')))).toHaveLength(1);
  });

  it('falls back to 20 for a non-numeric limit', async () => {
    expect(await users(await GET(authed('?limit=abc')))).toHaveLength(20);
  });

  it('falls back to 20 for an empty limit', async () => {
    expect(await users(await GET(authed('?limit=')))).toHaveLength(20);
  });

  it('never includes email or password in the response', async () => {
    for (const query of ['', '?q=alex', '?q=gary', '?limit=50']) {
      const res = await GET(authed(query));
      const text = await res.text();
      expect(text).not.toMatch(/email|password|@test\.com|hashed-password-value/);
      const body = JSON.parse(text) as { users: Record<string, unknown>[] };
      expect(body.users.length).toBeGreaterThan(0);
      for (const u of body.users) {
        expect(Object.keys(u).sort()).toEqual(['id', 'is_guest', 'username']);
      }
    }
  });
});

describe('POST /api/users', () => {
  it('returns 401 without a session', async () => {
    const res = await POST(post({ username: 'Someone' }));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
  });

  it('returns the existing player with 200, matching case-insensitively', async () => {
    const res = await POST(authedPost({ username: '  alex ' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: 1, username: 'Alex', is_guest: false, created: false });
  });

  it('creates a guest player with 201 and does not leak private fields', async () => {
    const res = await POST(authedPost({ username: 'New   Guest' }));
    expect(res.status).toBe(201);
    const text = await res.text();
    expect(text).not.toMatch(/email|password|players\.local/);
    const body = JSON.parse(text);
    expect(body).toMatchObject({ username: 'New Guest', is_guest: true, created: true });
    expect(typeof body.id).toBe('number');

    const found = await users(await GET(authed('?q=new%20guest')));
    expect(found).toEqual([{ id: body.id, username: 'New Guest', is_guest: true }]);
  });

  it('returns 400 when the username is missing or blank', async () => {
    for (const body of [{}, { username: '   ' }]) {
      const res = await POST(authedPost(body));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'Username is required' });
    }
  });

  it('returns 400 when the username is too short or too long', async () => {
    const short = await POST(authedPost({ username: 'A' }));
    expect(short.status).toBe(400);
    expect(await short.json()).toEqual({ error: 'Player name must be at least 2 characters' });

    const long = await POST(authedPost({ username: 'x'.repeat(41) }));
    expect(long.status).toBe(400);
    expect(await long.json()).toEqual({ error: 'Player name must be at most 40 characters' });
  });

  it.each(['\u200B\u200B', '\u2060\uFEFF\u200D', '\u200B A \u200B'])(
    'returns 400 for a name without 2 visible characters (%j) (#91)',
    async (username) => {
      const res = await POST(authedPost({ username }));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'Player name must be at least 2 characters' });
    }
  );

  it('still creates guests with non-ASCII names such as Zoë and ZOË Lee', async () => {
    for (const username of ['Zoë', 'ZOË Lee']) {
      const res = await POST(authedPost({ username }));
      expect(res.status).toBe(201);
      expect(await res.json()).toMatchObject({ username, is_guest: true, created: true });
    }
  });

  it.each(['not json', '{', ''])('returns 400 for a body that is not JSON (%j)', async (raw) => {
    const res = await POST(authedRawPost(raw));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid JSON body' });
  });

  it.each(['null', '"x"', '42', '[]', '[{"username":"Alex"}]'])(
    'returns 400 for a JSON body that is not an object (%s)',
    async (raw) => {
      const res = await POST(authedRawPost(raw));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'Invalid JSON body' });
    }
  );

  it('returns 401 for a malformed body without a session', async () => {
    const res = await POST(
      new NextRequest('http://test/api/users', { method: 'POST', body: 'not json' })
    );
    expect(res.status).toBe(401);
  });
});

describe('guests per account (#155)', () => {
  it("creates the caller's own guest and hides it from other accounts", async () => {
    const created = await POST(authedPost({ username: 'Guest 1' }));
    expect(created.status).toBe(201);
    const mine = await created.json();
    expect(mine).toMatchObject({ username: 'Guest 1', is_guest: true, created: true });

    // Malex (id 3) gets a different "Guest 1".
    const otherToken = await signToken({ userId: 3, username: 'Malex', email: 'malex@test.com' });
    const otherPost = await POST(post({ username: 'guest 1' }, { authorization: `Bearer ${otherToken}` }));
    expect(otherPost.status).toBe(201);
    const theirs = await otherPost.json();
    expect(theirs.id).not.toBe(mine.id);

    // Each sees only its own in search.
    expect((await users(await GET(authed('?q=guest%201')))).map((u) => u.id)).toEqual([mine.id]);
    const otherSearch = await GET(get('?q=guest%201', { authorization: `Bearer ${otherToken}` }));
    expect((await users(otherSearch)).map((u) => u.id)).toEqual([theirs.id]);

    // Asking again finds the caller's own guest.
    const again = await POST(authedPost({ username: 'GUEST 1' }));
    expect(again.status).toBe(200);
    expect((await again.json()).id).toBe(mine.id);
  });
});

// #179: a guest whose address an older account holds gives a clear 400.
describe('POST /api/users with a guest address that is already taken (#179)', () => {
  it('returns 400 with a clear error and creates nothing', async () => {
    await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, 'hash', 0)`,
      args: ['Old Squatter', 'old squatter', guestEmailFor('Held Guest', 1)],
    });
    const before = Number((await db.execute('SELECT COUNT(*) AS n FROM users')).rows[0].n);

    const res = await POST(authedPost({ username: 'Held-Guest' }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'The guest name "Held-Guest" is not available; choose another name',
    });
    expect(Number((await db.execute('SELECT COUNT(*) AS n FROM users')).rows[0].n)).toBe(before);
  });
});
