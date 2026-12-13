import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import type { Client } from '@libsql/client';
import { freshDb } from '../helpers';
import { POST as register } from '@/app/api/auth/register/route';
import { POST as login } from '@/app/api/auth/login/route';
import { POST as logout } from '@/app/api/auth/logout/route';
import { verifyToken } from '@/lib/auth';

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
        sql: `INSERT INTO users (username, email, password, is_guest) VALUES (?, ?, ?, 0)`,
        args: ['Taken', 'taken@test.com', await bcrypt.hash('secret1', 4)],
      });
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
      sql: `INSERT INTO users (username, email, password, is_guest) VALUES (?, ?, ?, 1)`,
      args: ['Guesty', 'guest+guesty@players.local', 'x'],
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
      sql: `INSERT INTO users (username, email, password, is_guest) VALUES (?, ?, ?, 1)`,
      args: ['GuestOnly', 'guest+guestonly@players.local', await bcrypt.hash('whatever', 4)],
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
        sql: `INSERT INTO users (username, email, password, is_guest) VALUES (?, ?, ?, 0)`,
        args: ['DupOlder', 'Dup@test.com', await bcrypt.hash('older-pass', 4)],
      });
      const newer = await db.execute({
        sql: `INSERT INTO users (username, email, password, is_guest) VALUES (?, ?, ?, 0)`,
        args: ['DupNewer', 'dup@test.com', await bcrypt.hash('newer-pass', 4)],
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
        sql: `INSERT INTO users (username, email, password, is_guest) VALUES (?, ?, ?, 1)`,
        args: ['MixGuest', 'Mix@test.com', await bcrypt.hash('mix-pass', 4)],
      });
      const full = await db.execute({
        sql: `INSERT INTO users (username, email, password, is_guest) VALUES (?, ?, ?, 0)`,
        args: ['MixFull', 'mix@test.com', await bcrypt.hash('mix-pass', 4)],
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
