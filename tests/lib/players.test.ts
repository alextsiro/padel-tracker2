import { beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@libsql/client';
import { freshDb } from '../helpers';
import {
  findOrCreatePlayer,
  findUserById,
  findUserByUsername,
  guestEmailFor,
  guestIdExpression,
  insertGuestStatement,
  legacyNameKey,
  lookupPlayer,
  graphemeCount,
  nameLengthError,
  normalizeUsername,
  searchUsers,
  visibleName,
} from '../../lib/players';

let db: Client;
let alexId: number;

beforeAll(async () => {
  db = await freshDb();
  const reg = await db.execute({
    sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, 0)`,
    args: ['Alex', 'alex', 'alex@test.com', 'hash'],
  });
  alexId = Number(reg.lastInsertRowid);
});

describe('name helpers', () => {
  it('normalises whitespace', () => {
    expect(normalizeUsername('  Ann   Lee ')).toBe('Ann Lee');
  });

  it('builds one legacy name key for whitespace and Unicode case variants', () => {
    expect(legacyNameKey('Ivy ')).toBe(legacyNameKey('Ivy'));
    expect(legacyNameKey('  ANN   lee')).toBe('ann lee');
    expect(legacyNameKey('Émile')).toBe(legacyNameKey('émile'));
    expect(legacyNameKey('Émile')).not.toBe(legacyNameKey('Emile'));
  });

  it('checks the 2 to 40 character name rule with a labelled error', () => {
    expect(nameLengthError('', 'Username')).toBe('Username must be at least 2 characters');
    expect(nameLengthError('A', 'Player name')).toBe('Player name must be at least 2 characters');
    expect(nameLengthError('Ab', 'Username')).toBeNull();
    expect(nameLengthError('x'.repeat(40), 'Username')).toBeNull();
    expect(nameLengthError('x'.repeat(41), 'Username')).toBe('Username must be at most 40 characters');
  });

  it('ignores invisible characters when checking the minimum length (#91)', () => {
    for (const name of [
      '\u200B\u200B',
      '\u200C\u200D\u2060\uFEFF',
      '\u00AD\u180E\u200E\u202E\u2066',
      '\u200B \u200B',
      'A\u200B',
      '\u3164\uFE0F',
    ]) {
      expect(nameLengthError(normalizeUsername(name), 'Username')).toBe(
        'Username must be at least 2 characters'
      );
    }
    expect(nameLengthError('A\u200BB', 'Player name')).toBeNull();
    expect(nameLengthError('Zoë', 'Player name')).toBeNull();
    expect(nameLengthError('ZOË Lee', 'Player name')).toBeNull();
    expect(nameLengthError('Zoe\u0308', 'Player name')).toBeNull();
  });

  it('counts the minimum in visible graphemes, not UTF-16 code units (#108)', () => {
    for (const name of [
      '\u{1F600}', // one emoji, two code units
      'e\u0301', // é in NFD form
      '\u00E9', // é in NFC form
      '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}', // family emoji (ZWJ sequence)
      '\u{1F1EC}\u{1F1F7}', // flag: two regional indicators
      '\u2800\u2800', // braille pattern blank
      '\u2800 \u2800',
      'A\u2800',
      '\u0600', // one prepended concatenation mark
    ]) {
      expect(nameLengthError(normalizeUsername(name), 'Username')).toBe(
        'Username must be at least 2 characters'
      );
    }
    expect(nameLengthError('\u674E\u660E', 'Player name')).toBeNull(); // 李明
    expect(nameLengthError('\u{1F600}\u{1F600}', 'Player name')).toBeNull();
    expect(nameLengthError('ZOE\u0308 Lee', 'Player name')).toBeNull();
  });

  it('counts prepended concatenation marks as visible (#108)', () => {
    const marks = ['\u0600', '\u0605', '\u06DD', '\u070F', '\u0890', '\u08E2', '\u{110BD}', '\u{110CD}'];
    for (const mark of marks) {
      expect(visibleName(`${mark} `)).toBe(mark);
    }
    expect(nameLengthError('\u0600 \u0601', 'Player name')).toBeNull();
    expect(nameLengthError('\u06DD\u0661 \u06DD\u0662', 'Player name')).toBeNull();
    expect(visibleName('\u200B\u2060\uFEFF\u00AD')).toBe('');
  });

  it('counts the maximum in visible graphemes (#108)', () => {
    const emoji = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
    expect(nameLengthError(emoji.repeat(40), 'Username')).toBeNull();
    expect(nameLengthError(emoji.repeat(41), 'Username')).toBe('Username must be at most 40 characters');
    expect(nameLengthError('e\u0301'.repeat(40), 'Username')).toBeNull();
    expect(nameLengthError('e\u0301'.repeat(41), 'Username')).toBe('Username must be at most 40 characters');
    expect(nameLengthError('\u674E'.repeat(40), 'Username')).toBeNull();
    expect(graphemeCount('Zoe\u0308')).toBe(3);
  });

  it('caps the name at 400 UTF-16 code units whatever it counts as (#108)', () => {
    const tooLong = 'Username must be at most 40 characters';
    expect(nameLengthError(`A${'\u200B'.repeat(10000)}B`, 'Username')).toBe(tooLong);
    expect(nameLengthError(`A${'\u0301'.repeat(10000)}B`, 'Username')).toBe(tooLong);
    expect(nameLengthError(`\u{1F600}${'\u200D'.repeat(1000)}\u{1F600}`, 'Username')).toBe(tooLong);
    expect(nameLengthError(`A${'\u0301'.repeat(397)}B`, 'Username')).toBeNull(); // 399 units
    expect(nameLengthError(`A${'\u0301'.repeat(398)}B`, 'Username')).toBeNull(); // 400 units
    expect(nameLengthError(`A${'\u0301'.repeat(399)}B`, 'Username')).toBe(tooLong); // 401 units
    expect(nameLengthError(`A${'\u200B'.repeat(399)}B`, 'Username')).toBe(tooLong);
  });

  it('measures the visible name without changing the stored name or key', () => {
    expect(visibleName('\u200B Ann \u2060 Lee\uFEFF')).toBe('Ann Lee');
    expect(normalizeUsername('Ann\u200B')).toBe('Ann\u200B');
    expect(legacyNameKey('Ann\u200B')).toBe('ann\u200B');
  });

  it('builds a guest email slug, with a fallback for symbol-only names', () => {
    expect(guestEmailFor('Ann Lee!')).toBe('guest+ann-lee@players.local');
    expect(guestEmailFor('!!!')).toBe('guest+player@players.local');
  });
});

describe('findOrCreatePlayer', () => {
  it('rejects a name made only of invisible characters and creates no user (#91)', async () => {
    await expect(findOrCreatePlayer(db, '\u200B\u200B')).rejects.toThrow(
      'Player name must be at least 2 characters'
    );
    await expect(lookupPlayer(db, { username: '\u200C\u200D' })).rejects.toThrow(
      'Player name must be at least 2 characters'
    );
    const { rows } = await db.execute({
      sql: `SELECT COUNT(*) AS n FROM users WHERE username_key IN (?, ?)`,
      args: ['\u200B\u200B', '\u200C\u200D'],
    });
    expect(Number(rows[0].n)).toBe(0);
  });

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

  it('normalises the name before reusing or creating a player', async () => {
    expect(await findOrCreatePlayer(db, '  ALEX ')).toMatchObject({ id: alexId, created: false });
    const cleo = await findOrCreatePlayer(db, '  Cleo   Day ');
    expect(cleo).toMatchObject({ username: 'Cleo Day', created: true });
    expect(await findOrCreatePlayer(db, 'cleo day')).toMatchObject({ id: cleo.id, created: false });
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

describe('lookupPlayer', () => {
  async function userCount(): Promise<number> {
    const { rows } = await db.execute('SELECT COUNT(*) AS n FROM users');
    return Number(rows[0].n);
  }

  it('finds existing users by name or id without writing anything', async () => {
    const before = await userCount();
    expect(await lookupPlayer(db, ' alex ')).toEqual({
      player: { id: alexId, username: 'Alex', is_guest: 0 },
    });
    expect(await lookupPlayer(db, { userId: alexId, username: 'Other' })).toMatchObject({
      player: { id: alexId },
    });
    expect(await lookupPlayer(db, { userId: 99999, username: 'alex' })).toMatchObject({
      player: { id: alexId },
    });
    expect(await userCount()).toBe(before);
  });

  it('returns an unknown name as a new guest without creating it', async () => {
    const before = await userCount();
    expect(await lookupPlayer(db, '  Brand   New ')).toEqual({
      guest: { username: 'Brand New', email: 'guest+brand-new@players.local' },
    });
    expect(await findUserByUsername(db, 'Brand New')).toBeNull();
    expect(await userCount()).toBe(before);
  });

  it('falls back to the owner of a colliding guest email', async () => {
    const owner = await findOrCreatePlayer(db, 'Mo-Mo');
    expect(await lookupPlayer(db, 'Mo Mo')).toMatchObject({ player: { id: owner.id } });
  });

  it('rejects missing input and invalid names', async () => {
    await expect(lookupPlayer(db, null)).rejects.toThrow('Player is required');
    await expect(lookupPlayer(db, { userId: 99999 })).rejects.toThrow('userId or username');
    await expect(lookupPlayer(db, 'x')).rejects.toThrow('at least 2');
    await expect(lookupPlayer(db, 'x'.repeat(41))).rejects.toThrow('at most 40');
  });
});

describe('insertGuestStatement and guestIdExpression', () => {
  async function idOf(guest: { username: string; email: string }): Promise<number | null> {
    const expr = guestIdExpression(guest);
    const { rows } = await db.execute({ sql: `SELECT ${expr.sql} AS id`, args: expr.args });
    return rows[0].id === null ? null : Number(rows[0].id);
  }

  it('creates the guest, and the expression finds it', async () => {
    const guest = { username: 'Fresh Guest', email: guestEmailFor('Fresh Guest') };
    expect(await idOf(guest)).toBeNull();
    await db.execute(await insertGuestStatement(guest));
    const created = await findUserByUsername(db, 'fresh guest');
    expect(created).toMatchObject({ username: 'Fresh Guest', is_guest: 1 });
    expect(await idOf(guest)).toBe(created!.id);
  });

  it('does nothing when the name or guest email was taken in the meantime', async () => {
    const guest = { username: 'Late Guest', email: guestEmailFor('Late Guest') };
    const statement = await insertGuestStatement(guest);
    const other = await findOrCreatePlayer(db, 'LATE GUEST');
    const result = await db.execute(statement);
    expect(result.rowsAffected).toBe(0);
    expect(await idOf(guest)).toBe(other.id);

    const emailOnly = { username: 'Late-Guest', email: guestEmailFor('Late-Guest') };
    const result2 = await db.execute(await insertGuestStatement(emailOnly));
    expect(result2.rowsAffected).toBe(0);
    expect(await idOf(emailOnly)).toBe(other.id);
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

// #81: every live lookup matches by the stored name key (legacyNameKey), which
// folds case for all of Unicode, and picks the lowest id when several users
// share a key, the same user the legacy backfill links.
describe('Unicode-aware name key', () => {
  let emileId: number;
  let twinIds: number[];

  async function addRegistered(username: string, email: string): Promise<number> {
    const res = await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, 'hash', 0)`,
      args: [username, legacyNameKey(username), email],
    });
    return Number(res.lastInsertRowid);
  }

  beforeAll(async () => {
    emileId = await addRegistered('Émile', 'emile@test.com');
    // Case variants that already share a key (allowed before #81).
    twinIds = [await addRegistered('Ørjan', 'orjan1@test.com'), await addRegistered('ØRJAN', 'orjan2@test.com')];
  });

  it('stores the key on every guest created', async () => {
    const created = await findOrCreatePlayer(db, '  Øystein   BERG ');
    await db.execute(await insertGuestStatement({ username: 'Çağla', email: guestEmailFor('Çağla') }));
    const { rows } = await db.execute({
      sql: `SELECT username, username_key FROM users WHERE username IN ('Øystein BERG', 'Çağla') ORDER BY id`,
      args: [],
    });
    expect(rows.map((r) => [r.username, r.username_key])).toEqual([
      ['Øystein BERG', 'øystein berg'],
      ['Çağla', 'çağla'],
    ]);
    expect(created.created).toBe(true);
  });

  it('finds a registered user by a non-ASCII case variant', async () => {
    expect(await findUserByUsername(db, 'émile')).toMatchObject({ id: emileId, username: 'Émile' });
    expect(await findUserByUsername(db, ' ÉMILE ')).toMatchObject({ id: emileId });
  });

  it('reuses the registered user instead of creating a guest', async () => {
    expect(await findOrCreatePlayer(db, 'émile')).toMatchObject({ id: emileId, created: false });
    expect(await lookupPlayer(db, 'émile')).toEqual({
      player: { id: emileId, username: 'Émile', is_guest: 0 },
    });
  });

  it('does not create a guest for a name whose key is taken', async () => {
    const statement = await insertGuestStatement({ username: 'émile', email: guestEmailFor('émile') });
    expect((await db.execute(statement)).rowsAffected).toBe(0);
    const expr = guestIdExpression({ username: 'émile', email: guestEmailFor('émile') });
    const { rows } = await db.execute({ sql: `SELECT ${expr.sql} AS id`, args: expr.args });
    expect(Number(rows[0].id)).toBe(emileId);
  });

  it('picks the lowest id when several users share a key, in every lookup', async () => {
    const [lowest] = twinIds;
    expect(await findUserByUsername(db, 'øRjAn')).toMatchObject({ id: lowest });
    expect(await findOrCreatePlayer(db, 'ØRJAN')).toMatchObject({ id: lowest, created: false });
    expect(await lookupPlayer(db, { username: 'ørjan' })).toMatchObject({ player: { id: lowest } });
    const expr = guestIdExpression({ username: 'ØRJAN', email: guestEmailFor('ØRJAN') });
    const { rows } = await db.execute({ sql: `SELECT ${expr.sql} AS id`, args: expr.args });
    expect(Number(rows[0].id)).toBe(lowest);
  });

  it('finds an exact key match in search, even for a non-ASCII case variant', async () => {
    // LIKE folds only ASCII, so "émile" is no substring of "Émile" for SQLite.
    const found = await searchUsers(db, 'émile', 50);
    expect(found.map((u) => u.id)).toEqual([emileId]);
  });

  it('refuses a user row inserted without a key', async () => {
    await expect(
      db.execute({
        sql: `INSERT INTO users (username, email, password) VALUES ('NoKey', 'nokey@test.com', 'hash')`,
        args: [],
      })
    ).rejects.toThrow('users.username_key is required');
  });
});
