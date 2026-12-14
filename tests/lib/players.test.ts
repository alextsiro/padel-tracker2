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
  lookupLegacyName,
  lookupPlayer,
  graphemeCount,
  type NewGuest,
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

  it('builds a guest email slug, with a hash fallback for symbol-only names (#182)', () => {
    expect(guestEmailFor('Ann Lee!')).toBe('guest+ann-lee@players.local');
    expect(guestEmailFor('!!!')).toMatch(/^guest\+x[0-9a-f]{12}@players\.local$/);
  });

  it('puts the owner id in the email of a guest that belongs to an account (#155)', () => {
    expect(guestEmailFor('Ann Lee!', 7)).toBe('guest+7+ann-lee@players.local');
    expect(guestEmailFor('Ann-Lee', 7)).toBe(guestEmailFor('Ann Lee', 7));
    expect(guestEmailFor('!!!', 7)).toMatch(/^guest\+7\+x[0-9a-f]{12}@players\.local$/);
    expect(guestEmailFor('Guest 1', 7)).not.toBe(guestEmailFor('Guest 1', 8));
  });
});

describe('findOrCreatePlayer', () => {
  it('rejects a name made only of invisible characters and creates no user (#91)', async () => {
    await expect(findOrCreatePlayer(db, '\u200B\u200B', alexId)).rejects.toThrow(
      'Player name must be at least 2 characters'
    );
    await expect(lookupPlayer(db, { username: '\u200C\u200D' }, alexId)).rejects.toThrow(
      'Player name must be at least 2 characters'
    );
    const { rows } = await db.execute({
      sql: `SELECT COUNT(*) AS n FROM users WHERE username_key IN (?, ?)`,
      args: ['\u200B\u200B', '\u200C\u200D'],
    });
    expect(Number(rows[0].n)).toBe(0);
  });

  it('reuses a registered user case-insensitively', async () => {
    const again = await findOrCreatePlayer(db, 'alex', alexId);
    expect(again).toMatchObject({ id: alexId, created: false, username: 'Alex' });
  });

  it('creates a guest once and reuses it afterwards', async () => {
    const bob = await findOrCreatePlayer(db, 'Bob', alexId);
    expect(bob.created).toBe(true);
    expect(bob.id).not.toBe(alexId);

    const bobAgain = await findOrCreatePlayer(db, 'BOB', alexId);
    expect(bobAgain).toMatchObject({ id: bob.id, created: false });

    const row = await db.execute({
      sql: `SELECT is_guest, email FROM users WHERE id = ?`,
      args: [bob.id],
    });
    expect(Number(row.rows[0].is_guest)).toBe(1);
    expect(String(row.rows[0].email)).toBe(`guest+${alexId}+bob@players.local`);
  });

  it('normalises the name before reusing or creating a player', async () => {
    expect(await findOrCreatePlayer(db, '  ALEX ', alexId)).toMatchObject({ id: alexId, created: false });
    const cleo = await findOrCreatePlayer(db, '  Cleo   Day ', alexId);
    expect(cleo).toMatchObject({ username: 'Cleo Day', created: true });
    expect(await findOrCreatePlayer(db, 'cleo day', alexId)).toMatchObject({ id: cleo.id, created: false });
  });

  it('rejects names that are too short or too long', async () => {
    await expect(findOrCreatePlayer(db, ' a ', alexId)).rejects.toThrow('at least 2');
    await expect(findOrCreatePlayer(db, 'x'.repeat(41), alexId)).rejects.toThrow('at most 40');
  });

  it('falls back to the email owner when the guest email collides', async () => {
    // "Jo-Jo" and "Jo Jo" are different usernames with the same guest email slug.
    const first = await findOrCreatePlayer(db, 'Jo-Jo', alexId);
    const second = await findOrCreatePlayer(db, 'Jo Jo', alexId);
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
    expect(await lookupPlayer(db, { username: ' alex ' }, alexId)).toEqual({
      player: { id: alexId, username: 'Alex', is_guest: 0 },
    });
    expect(await lookupPlayer(db, { userId: alexId, username: 'Other' }, alexId)).toMatchObject({
      player: { id: alexId },
    });
    expect(await lookupPlayer(db, { userId: 99999, username: 'alex' }, alexId)).toMatchObject({
      player: { id: alexId },
    });
    expect(await userCount()).toBe(before);
  });

  it('returns an unknown name as a new guest without creating it', async () => {
    const before = await userCount();
    expect(await lookupPlayer(db, '  Brand   New ', alexId)).toEqual({
      guest: { username: 'Brand New', email: `guest+${alexId}+brand-new@players.local`, ownerId: alexId },
    });
    expect(await findUserByUsername(db, 'Brand New')).toBeNull();
    expect(await userCount()).toBe(before);
  });

  it('falls back to the owner of a colliding guest email', async () => {
    const owner = await findOrCreatePlayer(db, 'Mo-Mo', alexId);
    expect(await lookupPlayer(db, 'Mo Mo', alexId)).toMatchObject({ player: { id: owner.id } });
  });

  it('rejects missing input and invalid names', async () => {
    await expect(lookupPlayer(db, null, alexId)).rejects.toThrow('Player is required');
    await expect(lookupPlayer(db, { userId: 99999 }, alexId)).rejects.toThrow('userId or username');
    await expect(lookupPlayer(db, 'x', alexId)).rejects.toThrow('at least 2');
    await expect(lookupPlayer(db, 'x'.repeat(41), alexId)).rejects.toThrow('at most 40');
  });
});

describe('insertGuestStatement and guestIdExpression', () => {
  async function idOf(guest: NewGuest): Promise<number | null> {
    const expr = guestIdExpression(guest);
    const { rows } = await db.execute({ sql: `SELECT ${expr.sql} AS id`, args: expr.args });
    return rows[0].id === null ? null : Number(rows[0].id);
  }

  it('creates the guest, and the expression finds it', async () => {
    const guest = { username: 'Fresh Guest', email: guestEmailFor('Fresh Guest'), ownerId: null };
    expect(await idOf(guest)).toBeNull();
    await db.execute(await insertGuestStatement(guest));
    const created = await findUserByUsername(db, 'fresh guest');
    expect(created).toMatchObject({ username: 'Fresh Guest', is_guest: 1 });
    expect(await idOf(guest)).toBe(created!.id);
  });

  it('does nothing when the name or guest email was taken in the meantime', async () => {
    const guest = { username: 'Late Guest', email: guestEmailFor('Late Guest', alexId), ownerId: alexId };
    const statement = await insertGuestStatement(guest);
    const other = await findOrCreatePlayer(db, 'LATE GUEST', alexId);
    const result = await db.execute(statement);
    expect(result.rowsAffected).toBe(0);
    expect(await idOf(guest)).toBe(other.id);

    const emailOnly = { username: 'Late-Guest', email: guestEmailFor('Late-Guest', alexId), ownerId: alexId };
    const result2 = await db.execute(await insertGuestStatement(emailOnly));
    expect(result2.rowsAffected).toBe(0);
    expect(await idOf(emailOnly)).toBe(other.id);
  });
});

describe('searchUsers', () => {
  it('matches a substring case-insensitively, exact and prefix matches first', async () => {
    await findOrCreatePlayer(db, 'Alexandra', alexId);
    await findOrCreatePlayer(db, 'Kalex', alexId);
    const found = await searchUsers(db, 'ALEX', 20, alexId);
    expect(found.map((u) => u.username)).toEqual(['Alex', 'Alexandra', 'Kalex']);
  });

  it('lists users alphabetically for an empty query and clamps the limit', async () => {
    const all = await searchUsers(db, '', 20, alexId);
    expect(all.length).toBeGreaterThan(1);
    expect(await searchUsers(db, '', 0, alexId)).toHaveLength(1);
  });

  it('treats _ and % in the query as literal characters, not wildcards', async () => {
    await findOrCreatePlayer(db, 'Ann_Lee', alexId);
    await findOrCreatePlayer(db, 'Top 10% Club', alexId);
    await findOrCreatePlayer(db, 'Back\\Slash', alexId);

    const underscore = await searchUsers(db, '_', 50, alexId);
    expect(underscore.map((u) => u.username)).toEqual(['Ann_Lee']);

    const percent = await searchUsers(db, '%', 50, alexId);
    expect(percent.map((u) => u.username)).toEqual(['Top 10% Club']);

    const backslash = await searchUsers(db, '\\', 50, alexId);
    expect(backslash.map((u) => u.username)).toEqual(['Back\\Slash']);

    // An underscore must not stand in for another character.
    expect(await searchUsers(db, 'Ann_', 50, alexId)).toHaveLength(1);
    expect(await searchUsers(db, 'Al_x', 50, alexId)).toEqual([]);
  });

  it('ranks a literal prefix match containing a wildcard character first', async () => {
    await findOrCreatePlayer(db, 'Zed_One', alexId);
    await findOrCreatePlayer(db, 'AZed_Two', alexId);
    await findOrCreatePlayer(db, 'ZedXOne', alexId);
    const found = await searchUsers(db, 'zed_', 50, alexId);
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
    const created = await findOrCreatePlayer(db, '  Øystein   BERG ', alexId);
    await db.execute(await insertGuestStatement({ username: 'Çağla', email: guestEmailFor('Çağla'), ownerId: null }));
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
    expect(await findOrCreatePlayer(db, 'émile', alexId)).toMatchObject({ id: emileId, created: false });
    expect(await lookupPlayer(db, { username: 'émile' }, alexId)).toEqual({
      player: { id: emileId, username: 'Émile', is_guest: 0 },
    });
    expect(await lookupLegacyName(db, 'émile')).toEqual({
      player: { id: emileId, username: 'Émile', is_guest: 0 },
    });
  });

  it('does not create a guest for a name whose key is taken', async () => {
    const statement = await insertGuestStatement({ username: 'émile', email: guestEmailFor('émile'), ownerId: null });
    expect((await db.execute(statement)).rowsAffected).toBe(0);
    const expr = guestIdExpression({ username: 'émile', email: guestEmailFor('émile'), ownerId: null });
    const { rows } = await db.execute({ sql: `SELECT ${expr.sql} AS id`, args: expr.args });
    expect(Number(rows[0].id)).toBe(emileId);
  });

  it('picks the lowest id when several users share a key, in every lookup', async () => {
    const [lowest] = twinIds;
    expect(await findUserByUsername(db, 'øRjAn')).toMatchObject({ id: lowest });
    expect(await findOrCreatePlayer(db, 'ØRJAN', alexId)).toMatchObject({ id: lowest, created: false });
    expect(await lookupPlayer(db, { username: 'ørjan' }, alexId)).toMatchObject({ player: { id: lowest } });
    const expr = guestIdExpression({ username: 'ØRJAN', email: guestEmailFor('ØRJAN'), ownerId: null });
    const { rows } = await db.execute({ sql: `SELECT ${expr.sql} AS id`, args: expr.args });
    expect(Number(rows[0].id)).toBe(lowest);
  });

  it('finds an exact key match in search, even for a non-ASCII case variant', async () => {
    // LIKE folds only ASCII, so "émile" is no substring of "Émile" for SQLite.
    const found = await searchUsers(db, 'émile', 50, alexId);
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

// #155: guests belong to the account that created them, so every account
// has its own "Guest 1", and a guest name never finds a registered account.
describe('guests scoped to their creator (#155)', () => {
  let beaId: number;
  let legacyGuestId: number;

  async function addUser(username: string, email: string, isGuest: 0 | 1): Promise<number> {
    const res = await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, 'hash', ?)`,
      args: [username, legacyNameKey(username), email, isGuest],
    });
    return Number(res.lastInsertRowid);
  }

  beforeAll(async () => {
    beaId = await addUser('Bea', 'bea@test.com', 0);
    // A guest from before #155: no owner, shared by name.
    legacyGuestId = await addUser('Old Guest', guestEmailFor('Old Guest'), 1);
  });

  it("gives two accounts' 'Guest 1' two different players", async () => {
    const alexGuest = await findOrCreatePlayer(db, 'Guest 1', alexId);
    const beaGuest = await findOrCreatePlayer(db, 'Guest 1', beaId);
    expect(alexGuest).toMatchObject({ username: 'Guest 1', is_guest: 1, created: true });
    expect(beaGuest).toMatchObject({ username: 'Guest 1', is_guest: 1, created: true });
    expect(beaGuest.id).not.toBe(alexGuest.id);

    expect(await lookupPlayer(db, 'guest 1', alexId)).toMatchObject({ player: { id: alexGuest.id } });
    expect(await lookupPlayer(db, ' GUEST   1', beaId)).toMatchObject({ player: { id: beaGuest.id } });

    const { rows } = await db.execute({
      sql: `SELECT id, guest_owner_id, email FROM users WHERE id IN (?, ?) ORDER BY id`,
      args: [alexGuest.id, beaGuest.id],
    });
    expect(rows.map((r) => [Number(r.guest_owner_id), String(r.email)])).toEqual([
      [alexId, `guest+${alexId}+guest-1@players.local`],
      [beaId, `guest+${beaId}+guest-1@players.local`],
    ]);
  });

  it('keeps "Ann Lee" and "Ann-Lee" one guest within an account, separate across accounts', async () => {
    const first = await findOrCreatePlayer(db, 'Ann Lee', alexId);
    expect(await findOrCreatePlayer(db, 'Ann-Lee', alexId)).toMatchObject({ id: first.id, created: false });
    expect(await lookupPlayer(db, 'ann-lee', alexId)).toMatchObject({ player: { id: first.id } });
    const other = await findOrCreatePlayer(db, 'Ann-Lee', beaId);
    expect(other.created).toBe(true);
    expect(other.id).not.toBe(first.id);
  });

  it('never resolves a plain guest name to a registered account', async () => {
    const account = await addUser('Guest 2', 'guest2-person@test.com', 0);
    expect(await lookupPlayer(db, 'Guest 2', alexId)).toEqual({
      guest: { username: 'Guest 2', email: guestEmailFor('Guest 2', alexId), ownerId: alexId },
    });
    // A name typed as { username } still finds the registered account.
    expect(await lookupPlayer(db, { username: 'guest 2' }, alexId)).toMatchObject({ player: { id: account } });
    expect(await findOrCreatePlayer(db, 'Guest 2', alexId)).toMatchObject({ id: account, created: false });
  });

  it("never finds another account's guest, by name or by id", async () => {
    const beaGuest = await findOrCreatePlayer(db, 'Only Bea', beaId);
    expect(await lookupPlayer(db, 'Only Bea', alexId)).toMatchObject({ guest: { ownerId: alexId } });
    expect(await lookupPlayer(db, { username: 'Only Bea' }, alexId)).toMatchObject({ guest: { ownerId: alexId } });
    await expect(lookupPlayer(db, { userId: beaGuest.id }, alexId)).rejects.toThrow('userId or username');
    // With a name as well, the id is ignored and the name resolves for the caller.
    expect(await lookupPlayer(db, { userId: beaGuest.id, username: 'Only Bea' }, alexId)).toMatchObject({
      guest: { ownerId: alexId },
    });
    // The owner may use its own guest's id.
    expect(await lookupPlayer(db, { userId: beaGuest.id }, beaId)).toMatchObject({ player: { id: beaGuest.id } });
    // The global legacy lookup ignores guests that belong to an account.
    expect(await findUserByUsername(db, 'Only Bea')).toBeNull();
    expect(await lookupLegacyName(db, 'Only Bea')).toMatchObject({ guest: { ownerId: null } });
  });

  it('finds a guest from before #155 by id only, and the legacy lookup by name', async () => {
    expect(await lookupPlayer(db, { userId: legacyGuestId }, alexId)).toMatchObject({
      player: { id: legacyGuestId },
    });
    expect(await lookupPlayer(db, 'Old Guest', alexId)).toMatchObject({ guest: { ownerId: alexId } });
    expect(await lookupPlayer(db, { username: 'Old Guest' }, alexId)).toMatchObject({ guest: { ownerId: alexId } });
    expect(await lookupLegacyName(db, 'old guest')).toMatchObject({ player: { id: legacyGuestId } });
    // By unowned guest email too ("Old-Guest" has the same slug).
    expect(await lookupLegacyName(db, 'Old-Guest')).toMatchObject({ player: { id: legacyGuestId } });
  });

  it("creates and finds each owner's guest with the statement and the id expression", async () => {
    const forAlex: NewGuest = { username: 'Pat Doe', email: guestEmailFor('Pat Doe', alexId), ownerId: alexId };
    const forBea: NewGuest = { username: 'Pat Doe', email: guestEmailFor('Pat Doe', beaId), ownerId: beaId };
    expect((await db.execute(await insertGuestStatement(forAlex))).rowsAffected).toBe(1);
    expect((await db.execute(await insertGuestStatement(forBea))).rowsAffected).toBe(1);
    expect((await db.execute(await insertGuestStatement(forBea))).rowsAffected).toBe(0);

    const ids: number[] = [];
    for (const guest of [forAlex, forBea]) {
      const expr = guestIdExpression(guest);
      const { rows } = await db.execute({ sql: `SELECT ${expr.sql} AS id`, args: expr.args });
      ids.push(Number(rows[0].id));
    }
    expect(ids[0]).not.toBe(ids[1]);
    const { rows } = await db.execute({
      sql: `SELECT guest_owner_id FROM users WHERE id IN (?, ?) ORDER BY id`,
      args: ids,
    });
    expect(rows.map((r) => Number(r.guest_owner_id))).toEqual([alexId, beaId]);
  });

  it("leaves other accounts' guests out of search", async () => {
    await findOrCreatePlayer(db, 'Searchable Guest', beaId);
    expect(await searchUsers(db, 'Searchable', 50, alexId)).toEqual([]);
    expect((await searchUsers(db, 'Searchable', 50, beaId)).map((u) => u.username)).toEqual(['Searchable Guest']);
    const all = (await searchUsers(db, '', 50, alexId)).map((u) => u.username);
    expect(all).toContain('Old Guest');
    expect(all).toContain('Bea');
    expect(all).not.toContain('Searchable Guest');
  });

  it('reports a guest that could not be created', async () => {
    // A registered account holding the guest email blocks the insert.
    await addUser('Blocker', guestEmailFor('Blocked Name', alexId), 0);
    await expect(findOrCreatePlayer(db, 'Blocked Name', alexId)).rejects.toThrow();
  });
});

// #179: an account registered with a guest-domain address before registration
// refused them can hold the address a guest would get. Creating that guest
// must fail with a clear error, never on the unique email index, and the
// lookup by guest email must never return that account as a guest.
describe('guest address already held by another row (#179)', () => {
  async function addAccount(username: string, email: string): Promise<number> {
    const res = await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, 'hash', 0)`,
      args: [username, legacyNameKey(username), email],
    });
    return Number(res.lastInsertRowid);
  }

  async function userCount(): Promise<number> {
    const { rows } = await db.execute('SELECT COUNT(*) AS n FROM users');
    return Number(rows[0].n);
  }

  it('refuses to create an owned guest whose address an account holds, with a clear error', async () => {
    const squatter = await addAccount('Squatter One', guestEmailFor('Taken Name', alexId));
    const before = await userCount();
    const error = 'The guest name "Taken Name" is not available; choose another name';

    await expect(lookupPlayer(db, 'Taken Name', alexId)).rejects.toThrow(error);
    await expect(lookupPlayer(db, { username: 'taken-name' }, alexId)).rejects.toThrow(
      'The guest name "taken-name" is not available'
    );
    await expect(findOrCreatePlayer(db, 'Taken Name', alexId)).rejects.toThrow(error);
    expect(await userCount()).toBe(before);

    // The id expression never resolves the guest to the account either.
    const expr = guestIdExpression({ username: 'Taken-Name', email: guestEmailFor('Taken Name', alexId), ownerId: alexId });
    const { rows } = await db.execute({ sql: `SELECT ${expr.sql} AS id`, args: expr.args });
    expect(rows[0].id).toBeNull();
    // The account itself is still found by its own name.
    expect(await findOrCreatePlayer(db, 'Squatter One', alexId)).toMatchObject({ id: squatter, created: false });
  });

  it('only blocks the owner whose address is held', async () => {
    const other = await addAccount('Other Owner', 'other-owner@test.com');
    expect(await findOrCreatePlayer(db, 'Taken Name', other)).toMatchObject({ is_guest: 1, created: true });
  });

  it('never returns an unowned account holding a legacy guest address as a guest', async () => {
    const account = await addAccount('Real Person', guestEmailFor('Legacy Squat'));
    await expect(lookupLegacyName(db, 'Legacy Squat')).rejects.toThrow(
      'The guest name "Legacy Squat" is not available'
    );
    // By its own name the legacy lookup still finds it, as before #155.
    expect(await lookupLegacyName(db, 'real person')).toMatchObject({ player: { id: account } });

    const expr = guestIdExpression({ username: 'Legacy-Squat', email: guestEmailFor('Legacy Squat'), ownerId: null });
    const { rows } = await db.execute({ sql: `SELECT ${expr.sql} AS id`, args: expr.args });
    expect(rows[0].id).toBeNull();
  });
});
