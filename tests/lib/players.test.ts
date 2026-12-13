import { beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@libsql/client';
import { freshDb } from '../helpers';
import {
  findOrCreatePlayer,
  findUserById,
  findUserByUsername,
  guestEmailFor,
  normalizeUsername,
  resolvePlayer,
  searchUsers,
} from '../../lib/players';

let db: Client;
let alexId: number;

beforeAll(async () => {
  db = await freshDb();
  const reg = await db.execute({
    sql: `INSERT INTO users (username, email, password, is_guest) VALUES (?, ?, ?, 0)`,
    args: ['Alex', 'alex@test.com', 'hash'],
  });
  alexId = Number(reg.lastInsertRowid);
});

describe('name helpers', () => {
  it('normalises whitespace', () => {
    expect(normalizeUsername('  Ann   Lee ')).toBe('Ann Lee');
  });

  it('builds a guest email slug, with a fallback for symbol-only names', () => {
    expect(guestEmailFor('Ann Lee!')).toBe('guest+ann-lee@players.local');
    expect(guestEmailFor('!!!')).toBe('guest+player@players.local');
  });
});

describe('findOrCreatePlayer', () => {
  it('reuses a registered user case-insensitively', async () => {
    const again = await findOrCreatePlayer(db, 'alex');
    expect(again).toMatchObject({ id: alexId, created: false, username: 'Alex' });
  });

  it('creates a guest once and reuses it afterwards', async () => {
    const bob = await findOrCreatePlayer(db, 'Bob');
    expect(bob.created).toBe(true);
    expect(bob.id).not.toBe(alexId);

    const bobAgain = await findOrCreatePlayer(db, 'BOB');
    expect(bobAgain).toMatchObject({ id: bob.id, created: false });

    const row = await db.execute({
      sql: `SELECT is_guest, email FROM users WHERE id = ?`,
      args: [bob.id],
    });
    expect(Number(row.rows[0].is_guest)).toBe(1);
    expect(String(row.rows[0].email)).toBe('guest+bob@players.local');
  });

  it('rejects names that are too short or too long', async () => {
    await expect(findOrCreatePlayer(db, ' a ')).rejects.toThrow('at least 2');
    await expect(findOrCreatePlayer(db, 'x'.repeat(41))).rejects.toThrow('at most 40');
  });

  it('falls back to the email owner when the guest email collides', async () => {
    // "Jo-Jo" and "Jo Jo" are different usernames with the same guest email slug.
    const first = await findOrCreatePlayer(db, 'Jo-Jo');
    const second = await findOrCreatePlayer(db, 'Jo Jo');
    expect(second).toMatchObject({ id: first.id, created: false });
  });
});

describe('lookups', () => {
  it('returns null for unknown or empty names and ids', async () => {
    expect(await findUserByUsername(db, '   ')).toBeNull();
    expect(await findUserByUsername(db, 'Nobody')).toBeNull();
    expect(await findUserById(db, 99999)).toBeNull();
  });

  it('finds a user by id', async () => {
    expect(await findUserById(db, alexId)).toMatchObject({ username: 'Alex', is_guest: 0 });
  });
});

describe('resolvePlayer', () => {
  it('accepts a plain string', async () => {
    expect((await resolvePlayer(db, 'ALEX')).id).toBe(alexId);
  });

  it('prefers a valid userId over the username', async () => {
    expect((await resolvePlayer(db, { userId: alexId, username: 'Other' })).id).toBe(alexId);
  });

  it('falls back to the username when the userId is unknown', async () => {
    expect((await resolvePlayer(db, { userId: 99999, username: 'alex' })).id).toBe(alexId);
  });

  it('throws on missing input', async () => {
    await expect(resolvePlayer(db, null)).rejects.toThrow('Player is required');
    await expect(resolvePlayer(db, { userId: 99999 })).rejects.toThrow('userId or username');
  });
});

describe('searchUsers', () => {
  it('matches a substring case-insensitively, exact and prefix matches first', async () => {
    await findOrCreatePlayer(db, 'Alexandra');
    await findOrCreatePlayer(db, 'Kalex');
    const found = await searchUsers(db, 'ALEX');
    expect(found.map((u) => u.username)).toEqual(['Alex', 'Alexandra', 'Kalex']);
  });

  it('lists users alphabetically for an empty query and clamps the limit', async () => {
    const all = await searchUsers(db, '');
    expect(all.length).toBeGreaterThan(1);
    expect(await searchUsers(db, '', 0)).toHaveLength(1);
  });

  it('treats _ and % in the query as literal characters, not wildcards', async () => {
    await findOrCreatePlayer(db, 'Ann_Lee');
    await findOrCreatePlayer(db, 'Top 10% Club');
    await findOrCreatePlayer(db, 'Back\\Slash');

    const underscore = await searchUsers(db, '_', 50);
    expect(underscore.map((u) => u.username)).toEqual(['Ann_Lee']);

    const percent = await searchUsers(db, '%', 50);
    expect(percent.map((u) => u.username)).toEqual(['Top 10% Club']);

    const backslash = await searchUsers(db, '\\', 50);
    expect(backslash.map((u) => u.username)).toEqual(['Back\\Slash']);

    // An underscore must not stand in for another character.
    expect(await searchUsers(db, 'Ann_', 50)).toHaveLength(1);
    expect(await searchUsers(db, 'Al_x', 50)).toEqual([]);
  });

  it('ranks a literal prefix match containing a wildcard character first', async () => {
    await findOrCreatePlayer(db, 'Zed_One');
    await findOrCreatePlayer(db, 'AZed_Two');
    await findOrCreatePlayer(db, 'ZedXOne');
    const found = await searchUsers(db, 'zed_', 50);
    expect(found.map((u) => u.username)).toEqual(['Zed_One', 'AZed_Two']);
  });
});
