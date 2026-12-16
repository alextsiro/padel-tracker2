import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createClient, type Client } from '@libsql/client';
import { schemaSnapshot } from '../helpers';

// lib/db.ts caches its client and init promise in module state, so every
// scenario writes its own database file and loads a fresh copy of the module.

const LEGACY_USERS = `CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
)`;

const CURRENT_USERS = `CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  is_guest INTEGER NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
)`;

const LEGACY_MATCHES = `CREATE TABLE matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  team1_score INTEGER NOT NULL,
  team2_score INTEGER NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
)`;

const CURRENT_MATCHES = `CREATE TABLE matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  team1_player1 TEXT NOT NULL,
  team1_player2 TEXT NOT NULL,
  team2_player1 TEXT NOT NULL,
  team2_player2 TEXT NOT NULL,
  team1_sets INTEGER NOT NULL,
  team2_sets INTEGER NOT NULL,
  created_by INTEGER NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (created_by) REFERENCES users(id)
)`;

const LEGACY_MATCH_PLAYERS = `CREATE TABLE match_players (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  team INTEGER NOT NULL CHECK(team IN (1, 2))
)`;

const CURRENT_MATCH_PLAYERS = `CREATE TABLE match_players (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  team INTEGER NOT NULL CHECK(team IN (1, 2)),
  position INTEGER NOT NULL DEFAULT 1 CHECK(position IN (1, 2)),
  FOREIGN KEY (match_id) REFERENCES matches(id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  UNIQUE(match_id, user_id),
  UNIQUE(match_id, team, position)
)`;

const CURRENT_INDEXES = [
  `CREATE INDEX idx_users_username_nocase ON users(username COLLATE NOCASE)`,
  `CREATE INDEX idx_match_players_user ON match_players(user_id)`,
  `CREATE INDEX idx_match_players_match ON match_players(match_id)`,
];

const insertUser = (id: number, name: string) =>
  `INSERT INTO users (id, username, email, password) VALUES (${id}, '${name}', '${name.toLowerCase()}@test.com', 'hash')`;

/** A user row at the latest schema, which requires the name key (migration 2). */
const insertKeyedUser = (id: number, name: string) =>
  `INSERT INTO users (id, username, username_key, email, password)
   VALUES (${id}, '${name}', '${name.toLowerCase()}', '${name.toLowerCase()}@test.com', 'hash')`;

const insertCurrentMatch = (id: number, names: [string, string, string, string], sets: [number, number]) =>
  `INSERT INTO matches (id, team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by)
   VALUES (${id}, '${names.join("', '")}', ${sets[0]}, ${sets[1]}, 1)`;

const openClients: Client[] = [];

/** Write `statements` into a new SQLite file and return its libSQL URL. */
async function seedFile(statements: string[]): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'padel-db-test-'));
  const url = `file:${join(dir, 'test.db')}`;
  const raw = createClient({ url });
  for (const sql of statements) await raw.execute(sql);
  raw.close();
  return url;
}

/** Load a fresh copy of lib/db pointed at `url` and run its initialisation. */
async function initDb(url: string): Promise<Client> {
  vi.resetModules();
  process.env.TURSO_DATABASE_URL = url;
  const { getDb } = await import('../../lib/db');
  const db = await getDb();
  openClients.push(db);
  return db;
}

async function columns(db: Client, table: string): Promise<string[]> {
  const info = await db.execute(`PRAGMA table_info(${table})`);
  return info.rows.map((r) => String(r.name));
}

async function count(db: Client, table: string): Promise<number> {
  const res = await db.execute(`SELECT COUNT(*) AS n FROM ${table}`);
  return Number(res.rows[0].n);
}

afterEach(() => {
  while (openClients.length) openClients.pop()!.close();
  vi.doUnmock('../../lib/stats');
  vi.doUnmock('@libsql/client');
});

describe('getDb on an empty database', () => {
  it('creates the current schema and indexes', async () => {
    const db = await initDb(await seedFile([]));

    expect(await columns(db, 'users')).toContain('is_guest');
    expect(await columns(db, 'matches')).toContain('team1_player1');
    expect(await columns(db, 'match_players')).toContain('position');

    const idx = await db.execute(
      `SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_%' ORDER BY name`
    );
    expect(idx.rows.map((r) => String(r.name))).toEqual([
      'idx_device_pairings_expires',
      'idx_devices_expires',
      'idx_devices_user',
      'idx_live_matches_opponent1',
      'idx_live_matches_opponent2',
      'idx_live_matches_partner',
      'idx_live_matches_scorer_key',
      'idx_live_matches_updated',
      'idx_match_players_match',
      'idx_match_players_user',
      'idx_matches_client_id',
      'idx_rate_limits_window',
      'idx_users_guest_owner',
      'idx_users_username',
      'idx_users_username_key',
      'idx_users_username_nocase',
    ]);
  });

  it('returns the same client and initialises once per module instance', async () => {
    vi.resetModules();
    process.env.TURSO_DATABASE_URL = await seedFile([]);
    const { getDb } = await import('../../lib/db');
    const [a, b] = await Promise.all([getDb(), getDb()]);
    openClients.push(a);
    expect(a).toBe(b);
    expect(await getDb()).toBe(a);
  });

  it('is idempotent when an already-current database is opened again', async () => {
    const url = await seedFile([]);
    const first = await initDb(url);
    await first.execute(insertKeyedUser(1, 'Alex'));
    await first.execute(insertCurrentMatch(1, ['Alex', 'Bob', 'Cara', 'Dana'], [2, 0]));

    // Second open backfills the unlinked match (three guests, four links).
    const second = await initDb(url);
    expect(await count(second, 'users')).toBe(4);
    expect(await count(second, 'match_players')).toBe(4);

    // Third open finds nothing to migrate or backfill.
    const third = await initDb(url);
    expect(await count(third, 'users')).toBe(4);
    expect(await count(third, 'matches')).toBe(1);
    expect(await count(third, 'match_players')).toBe(4);
  });
});

describe('migrating old schemas', () => {
  it('adds is_guest to a users table that lacks it, keeping rows', async () => {
    const url = await seedFile([LEGACY_USERS, insertUser(1, 'Alex'), insertUser(2, 'Bob')]);
    const db = await initDb(url);

    expect(await columns(db, 'users')).toContain('is_guest');
    const { rows } = await db.execute(`SELECT id, username, is_guest FROM users ORDER BY id`);
    expect(rows.map((r) => [Number(r.id), String(r.username), Number(r.is_guest)])).toEqual([
      [1, 'Alex', 0],
      [2, 'Bob', 0],
    ]);
  });

  it('drops a legacy matches table without team1_player1 and recreates it', async () => {
    const url = await seedFile([
      CURRENT_USERS,
      insertUser(1, 'Alex'),
      LEGACY_MATCHES,
      `INSERT INTO matches (team1_score, team2_score) VALUES (6, 4)`,
      LEGACY_MATCH_PLAYERS,
      `INSERT INTO match_players (match_id, user_id, team) VALUES (1, 1, 1)`,
    ]);
    const db = await initDb(url);

    const cols = await columns(db, 'matches');
    expect(cols).toContain('team1_player1');
    expect(cols).not.toContain('team1_score');
    // Legacy matches cannot be converted, so they and their links are discarded.
    expect(await count(db, 'matches')).toBe(0);
    expect(await count(db, 'match_players')).toBe(0);
    // Users survive.
    expect(await count(db, 'users')).toBe(1);
  });

  // Bug #26: `DELETE FROM match_players` used to throw here and a catch-all
  // swallowed it, so the legacy matches table was never dropped.
  it('drops a legacy matches table even when match_players does not exist', async () => {
    const url = await seedFile([
      CURRENT_USERS,
      LEGACY_MATCHES,
      `INSERT INTO matches (team1_score, team2_score) VALUES (6, 4)`,
    ]);
    const db = await initDb(url);
    const cols = await columns(db, 'matches');
    expect(cols).toContain('team1_player1');
    expect(cols).not.toContain('team1_score');
    expect(await count(db, 'matches')).toBe(0);
    expect(await columns(db, 'match_players')).toContain('position');
  });

  it('surfaces an unexpected error from the legacy matches migration', async () => {
    const url = await seedFile([
      CURRENT_USERS,
      LEGACY_MATCHES,
      `INSERT INTO matches (team1_score, team2_score) VALUES (6, 4)`,
      LEGACY_MATCH_PLAYERS,
      `INSERT INTO match_players (match_id, user_id, team) VALUES (1, 1, 1)`,
      `CREATE TRIGGER block_delete BEFORE DELETE ON match_players
       BEGIN SELECT RAISE(ABORT, 'delete blocked'); END`,
    ]);
    vi.resetModules();
    process.env.TURSO_DATABASE_URL = url;
    const { getDb } = await import('../../lib/db');
    await expect(getDb()).rejects.toThrow('delete blocked');

    // The clear and the drop run in one batch, so nothing was half-applied.
    const raw = createClient({ url });
    openClients.push(raw);
    expect(await columns(raw, 'matches')).toContain('team1_score');
    expect(await count(raw, 'matches')).toBe(1);
    expect(await count(raw, 'match_players')).toBe(1);
  });

  it('rebuilds match_players without position, keeping one row per match and team', async () => {
    const names: [string, string, string, string] = ['Alex', 'Bob', 'Cara', 'Dana'];
    const url = await seedFile([
      CURRENT_USERS,
      ...names.map((n, i) => insertUser(i + 1, n)),
      CURRENT_MATCHES,
      insertCurrentMatch(1, names, [2, 1]),
      insertCurrentMatch(2, names, [0, 2]),
      LEGACY_MATCH_PLAYERS,
      `INSERT INTO match_players (id, match_id, user_id, team) VALUES (1, 1, 1, 1), (2, 1, 3, 2), (3, 2, 2, 1), (4, 2, 4, 2)`,
    ]);
    const db = await initDb(url);

    expect(await columns(db, 'match_players')).toContain('position');
    const { rows } = await db.execute(
      `SELECT id, match_id, user_id, team, position FROM match_players ORDER BY id`
    );
    expect(rows.map((r) => [r.id, r.match_id, r.user_id, r.team, r.position].map(Number))).toEqual([
      [1, 1, 1, 1, 1],
      [2, 1, 3, 2, 1],
      [3, 2, 2, 1, 1],
      [4, 2, 4, 2, 1],
    ]);

    // The new UNIQUE(match_id, team, position) constraint is in force.
    await expect(
      db.execute(`INSERT INTO match_players (match_id, user_id, team, position) VALUES (1, 2, 1, 1)`)
    ).rejects.toThrow();
    const tables = await db.execute(
      `SELECT name FROM sqlite_master WHERE type='table' AND name='match_players_new'`
    );
    expect(tables.rows).toHaveLength(0);
  });

  // Bug #25: every legacy row used to be copied with position 1, so the second
  // player of each team was dropped under UNIQUE(match_id, team, position).
  it('keeps all four players per match when adding position', async () => {
    const names: [string, string, string, string] = ['Alex', 'Bob', 'Cara', 'Dana'];
    const url = await seedFile([
      CURRENT_USERS,
      ...names.map((n, i) => insertUser(i + 1, n)),
      CURRENT_MATCHES,
      insertCurrentMatch(1, names, [2, 1]),
      LEGACY_MATCH_PLAYERS,
      `INSERT INTO match_players (match_id, user_id, team) VALUES (1, 1, 1), (1, 2, 1), (1, 3, 2), (1, 4, 2)`,
    ]);
    const db = await initDb(url);
    expect(await count(db, 'match_players')).toBe(4);
    const { rows } = await db.execute(
      `SELECT match_id, user_id, team, position FROM match_players ORDER BY id`
    );
    expect(rows.map((r) => [r.match_id, r.user_id, r.team, r.position].map(Number))).toEqual([
      [1, 1, 1, 1],
      [1, 2, 1, 2],
      [1, 3, 2, 1],
      [1, 4, 2, 2],
    ]);
  });

  it('numbers positions by id within each match and team, whatever the insert order', async () => {
    const names: [string, string, string, string] = ['Alex', 'Bob', 'Cara', 'Dana'];
    const url = await seedFile([
      CURRENT_USERS,
      ...names.map((n, i) => insertUser(i + 1, n)),
      CURRENT_MATCHES,
      insertCurrentMatch(1, names, [2, 1]),
      insertCurrentMatch(2, names, [0, 2]),
      LEGACY_MATCH_PLAYERS,
      `INSERT INTO match_players (id, match_id, user_id, team) VALUES
        (10, 2, 4, 2), (11, 1, 3, 2), (12, 2, 1, 1), (13, 1, 2, 1),
        (14, 2, 3, 2), (15, 1, 4, 2), (16, 1, 1, 1), (17, 2, 2, 1)`,
    ]);
    const db = await initDb(url);
    const { rows } = await db.execute(
      `SELECT id, match_id, user_id, team, position FROM match_players ORDER BY match_id, team, position`
    );
    expect(rows.map((r) => [r.id, r.match_id, r.user_id, r.team, r.position].map(Number))).toEqual([
      [13, 1, 2, 1, 1],
      [16, 1, 1, 1, 2],
      [11, 1, 3, 2, 1],
      [15, 1, 4, 2, 2],
      [12, 2, 1, 1, 1],
      [17, 2, 2, 1, 2],
      [10, 2, 4, 2, 1],
      [14, 2, 3, 2, 2],
    ]);
  });

  it('drops duplicate users and extra team players on purpose, keeping the lowest ids', async () => {
    const names = ['Alex', 'Bob', 'Cara', 'Dana', 'Eve'];
    const url = await seedFile([
      CURRENT_USERS,
      ...names.map((n, i) => insertUser(i + 1, n)),
      CURRENT_MATCHES,
      insertCurrentMatch(1, ['Alex', 'Bob', 'Cara', 'Dana'], [2, 1]),
      LEGACY_MATCH_PLAYERS,
      // id 2 repeats Alex on team 1, id 4 repeats Alex on team 2: both are
      // duplicates of id 1. Team 2 then has Cara, Dana and Eve: Eve (id 7) is
      // the third player and is dropped.
      `INSERT INTO match_players (id, match_id, user_id, team) VALUES
        (1, 1, 1, 1), (2, 1, 1, 1), (3, 1, 2, 1), (4, 1, 1, 2),
        (5, 1, 3, 2), (6, 1, 4, 2), (7, 1, 5, 2)`,
    ]);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const db = await initDb(url);

    const { rows } = await db.execute(
      `SELECT id, user_id, team, position FROM match_players ORDER BY id`
    );
    expect(rows.map((r) => [r.id, r.user_id, r.team, r.position].map(Number))).toEqual([
      [1, 1, 1, 1],
      [3, 2, 1, 2],
      [5, 3, 2, 1],
      [6, 4, 2, 2],
    ]);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0][0]).toContain('dropped 3 row(s)');
    warnSpy.mockRestore();
  });

  it('does not warn when every row fits the new constraints', async () => {
    const names: [string, string, string, string] = ['Alex', 'Bob', 'Cara', 'Dana'];
    const url = await seedFile([
      CURRENT_USERS,
      ...names.map((n, i) => insertUser(i + 1, n)),
      CURRENT_MATCHES,
      insertCurrentMatch(1, names, [2, 1]),
      LEGACY_MATCH_PLAYERS,
      `INSERT INTO match_players (match_id, user_id, team) VALUES (1, 1, 1), (1, 2, 1), (1, 3, 2), (1, 4, 2)`,
    ]);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await initDb(url);
    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });
});

// Bug #41: a failed init used to be cached, so every later getDb() call
// rejected until the process restarted.
describe('retrying a failed initialisation', () => {
  const blockedLegacyDb = () =>
    seedFile([
      CURRENT_USERS,
      LEGACY_MATCHES,
      `INSERT INTO matches (team1_score, team2_score) VALUES (6, 4)`,
      LEGACY_MATCH_PLAYERS,
      `INSERT INTO match_players (match_id, user_id, team) VALUES (1, 1, 1)`,
      `CREATE TRIGGER block_delete BEFORE DELETE ON match_players
       BEGIN SELECT RAISE(ABORT, 'delete blocked'); END`,
    ]);

  /** Load lib/db with createClient wrapped so the test sees every client it opens. */
  async function loadTrackingClients(url: string) {
    vi.resetModules();
    const created: Client[] = [];
    vi.doMock('@libsql/client', async (importOriginal) => {
      const actual = await importOriginal<typeof import('@libsql/client')>();
      return {
        ...actual,
        createClient: (config: Parameters<typeof actual.createClient>[0]) => {
          const c = actual.createClient(config);
          created.push(c);
          return c;
        },
      };
    });
    process.env.TURSO_DATABASE_URL = url;
    const { getDb } = await import('../../lib/db');
    return { getDb, created };
  }

  it('retries on the next getDb() call once the cause is gone', async () => {
    const url = await blockedLegacyDb();
    const { getDb, created } = await loadTrackingClients(url);

    await expect(getDb()).rejects.toThrow('delete blocked');

    const raw = createClient({ url });
    openClients.push(raw);
    await raw.execute(`DROP TRIGGER block_delete`);

    const db = await getDb();
    openClients.push(db);
    expect(await columns(db, 'matches')).toContain('team1_player1');
    expect(await count(db, 'matches')).toBe(0);
    expect(await columns(db, 'match_players')).toContain('position');

    // The failed client was closed and replaced, not leaked.
    expect(created).toHaveLength(2);
    expect(created[0].closed).toBe(true);
    expect(created[1]).toBe(db);
    expect(db.closed).toBe(false);
    expect(await getDb()).toBe(db);
  });

  it('rejects every caller of a failed attempt, then retries once', async () => {
    const url = await blockedLegacyDb();
    const { getDb, created } = await loadTrackingClients(url);

    const results = await Promise.allSettled([getDb(), getDb()]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(created).toHaveLength(1);

    // Still failing: each new attempt opens one client and closes it again.
    await expect(getDb()).rejects.toThrow('delete blocked');
    expect(created).toHaveLength(2);
    expect(created.every((c) => c.closed)).toBe(true);
  });

  it('lets two instances migrate the same legacy database at once', async () => {
    const url = await seedFile([
      CURRENT_USERS,
      LEGACY_MATCHES,
      `INSERT INTO matches (team1_score, team2_score) VALUES (6, 4)`,
    ]);
    process.env.TURSO_DATABASE_URL = url;
    vi.resetModules();
    const a = await import('../../lib/db');
    vi.resetModules();
    const b = await import('../../lib/db');
    expect(a.getDb).not.toBe(b.getDb);

    const [dbA, dbB] = await Promise.all([a.getDb(), b.getDb()]);
    openClients.push(dbA, dbB);
    expect(await columns(dbA, 'matches')).toContain('team1_player1');
    expect(await count(dbB, 'matches')).toBe(0);
  });
});

describe('startup backfill', () => {
  it('links unlinked free-text matches to users when the database opens', async () => {
    const url = await seedFile([
      CURRENT_USERS,
      insertUser(1, 'Alex'),
      CURRENT_MATCHES,
      insertCurrentMatch(1, ['alex', 'Bob', 'Cara', 'Dana'], [2, 1]),
      insertCurrentMatch(2, ['Bob', 'Bob', 'Cara', 'Eve'], [1, 2]),
    ]);
    const db = await initDb(url);

    const { rows } = await db.execute(`
      SELECT mp.match_id, u.username, mp.team, mp.position
      FROM match_players mp JOIN users u ON u.id = mp.user_id
      ORDER BY mp.match_id, mp.team, mp.position
    `);
    expect(rows.map((r) => [Number(r.match_id), String(r.username), Number(r.team), Number(r.position)])).toEqual([
      [1, 'Alex', 1, 1],
      [1, 'Bob', 1, 2],
      [1, 'Cara', 2, 1],
      [1, 'Dana', 2, 2],
      // Duplicate name in one match is linked once.
      [2, 'Bob', 1, 1],
      [2, 'Cara', 2, 1],
      [2, 'Eve', 2, 2],
    ]);

    // Existing registered user is reused; new names become guests.
    const users = await db.execute(`SELECT username, is_guest FROM users ORDER BY id`);
    expect(users.rows.map((r) => [String(r.username), Number(r.is_guest)])).toEqual([
      ['Alex', 0],
      ['Bob', 1],
      ['Cara', 1],
      ['Dana', 1],
      ['Eve', 1],
    ]);
  });

  it('logs and continues when the backfill fails', async () => {
    const url = await seedFile([]);
    vi.resetModules();
    vi.doMock('../../lib/stats', () => ({
      backfillMatchPlayers: vi.fn().mockRejectedValue(new Error('boom')),
    }));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    process.env.TURSO_DATABASE_URL = url;
    const { getDb } = await import('../../lib/db');

    const db = await getDb();
    openClients.push(db);
    expect(errorSpy).toHaveBeenCalledWith('match_players backfill failed:', expect.any(Error));
    expect(await columns(db, 'match_players')).toContain('position');
    errorSpy.mockRestore();
  });
});

// Issue #11: every starting point ends at the same schema, recorded in
// schema_migrations, and running the migrations again changes nothing.
describe('versioned migrations', () => {
  const names: [string, string, string, string] = ['Alex', 'Bob', 'Cara', 'Dana'];
  const scenarios: [string, string[]][] = [
    ['users without is_guest', [LEGACY_USERS, insertUser(1, 'Alex')]],
    [
      'legacy matches with match_players',
      [
        CURRENT_USERS,
        insertUser(1, 'Alex'),
        LEGACY_MATCHES,
        `INSERT INTO matches (team1_score, team2_score) VALUES (6, 4)`,
        LEGACY_MATCH_PLAYERS,
        `INSERT INTO match_players (match_id, user_id, team) VALUES (1, 1, 1)`,
      ],
    ],
    [
      'legacy matches without match_players',
      [CURRENT_USERS, LEGACY_MATCHES, `INSERT INTO matches (team1_score, team2_score) VALUES (6, 4)`],
    ],
    [
      'match_players without position',
      [
        CURRENT_USERS,
        ...names.map((n, i) => insertUser(i + 1, n)),
        CURRENT_MATCHES,
        insertCurrentMatch(1, names, [2, 1]),
        LEGACY_MATCH_PLAYERS,
        `INSERT INTO match_players (match_id, user_id, team) VALUES (1, 1, 1), (1, 2, 1), (1, 3, 2), (1, 4, 2)`,
      ],
    ],
    [
      'every legacy step at once',
      [
        LEGACY_USERS,
        insertUser(1, 'Alex'),
        LEGACY_MATCHES,
        `INSERT INTO matches (team1_score, team2_score) VALUES (6, 4)`,
        LEGACY_MATCH_PLAYERS,
        `INSERT INTO match_players (match_id, user_id, team) VALUES (1, 1, 1)`,
      ],
    ],
    ['current schema from before versioning', [CURRENT_USERS, CURRENT_MATCHES, CURRENT_MATCH_PLAYERS, ...CURRENT_INDEXES]],
    ['current tables missing their indexes', [CURRENT_USERS, CURRENT_MATCHES, CURRENT_MATCH_PLAYERS]],
  ];

  const ALL_VERSIONS = [
    [1, 'initial schema'],
    [2, 'username key'],
    [3, 'device pairing'],
    [4, 'match client id'],
    [5, 'devices'],
    [6, 'pairing last poll'],
    [7, 'guest owner'],
    [8, 'live matches'],
  ];

  async function recorded(db: Client): Promise<[number, string][]> {
    const res = await db.execute(`SELECT version, name FROM schema_migrations ORDER BY version`);
    return res.rows.map((r) => [Number(r.version), String(r.name)]);
  }

  it.each(scenarios)('brings a database with %s to the fresh schema', async (_label, statements) => {
    const fresh = await initDb(await seedFile([]));
    const expected = await schemaSnapshot(fresh);
    expect(expected.some((line) => line.startsWith('table schema_migrations'))).toBe(true);

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const db = await initDb(await seedFile(statements));
    warnSpy.mockRestore();
    expect(await schemaSnapshot(db)).toEqual(expected);
    expect(await recorded(db)).toEqual(ALL_VERSIONS);
  });

  it.each([['an empty database', []] as [string, string[]], ...scenarios])(
    'changes nothing when run twice on %s',
    async (_label, statements) => {
      const url = await seedFile(statements);
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const db = await initDb(url);
      warnSpy.mockRestore();
      const schema = await schemaSnapshot(db);
      const versions = await db.execute(`SELECT * FROM schema_migrations ORDER BY version`);
      const users = await db.execute(`SELECT * FROM users ORDER BY id`);
      const links = await db.execute(`SELECT * FROM match_players ORDER BY id`);

      const { migrations, runMigrations } = await import('../../lib/migrations');
      expect(await runMigrations(db, migrations)).toEqual([]);
      // And again through a fresh start of the app.
      const again = await initDb(url);

      expect(await schemaSnapshot(again)).toEqual(schema);
      expect((await again.execute(`SELECT * FROM schema_migrations ORDER BY version`)).rows).toEqual(versions.rows);
      expect((await again.execute(`SELECT * FROM users ORDER BY id`)).rows).toEqual(users.rows);
      expect((await again.execute(`SELECT * FROM match_players ORDER BY id`)).rows).toEqual(links.rows);
    }
  );

  it('records version 1 for a database already at the current schema without running it', async () => {
    const url = await seedFile([
      CURRENT_USERS,
      CURRENT_MATCHES,
      CURRENT_MATCH_PLAYERS,
      ...CURRENT_INDEXES,
      insertUser(1, 'Alex'),
    ]);
    vi.resetModules();
    process.env.TURSO_DATABASE_URL = url;
    const { initialSchema } = await import('../../lib/migrations/001_initial_schema');
    const upSpy = vi.spyOn(initialSchema, 'up');
    const { getDb } = await import('../../lib/db');
    const db = await getDb();
    openClients.push(db);

    expect(upSpy).not.toHaveBeenCalled();
    expect(await recorded(db)).toEqual(ALL_VERSIONS);
    expect(await count(db, 'users')).toBe(1);
  });

  it('runs version 1 when a legacy database is not yet at the current schema', async () => {
    const url = await seedFile([LEGACY_USERS]);
    vi.resetModules();
    process.env.TURSO_DATABASE_URL = url;
    const { initialSchema } = await import('../../lib/migrations/001_initial_schema');
    const upSpy = vi.spyOn(initialSchema, 'up');
    const { getDb } = await import('../../lib/db');
    openClients.push(await getDb());
    expect(upSpy).toHaveBeenCalledTimes(1);
  });

  it('does not record version 1 when it fails, so the retry runs it', async () => {
    const url = await seedFile([
      CURRENT_USERS,
      LEGACY_MATCHES,
      LEGACY_MATCH_PLAYERS,
      `INSERT INTO match_players (match_id, user_id, team) VALUES (1, 1, 1)`,
      `CREATE TRIGGER block_delete BEFORE DELETE ON match_players
       BEGIN SELECT RAISE(ABORT, 'delete blocked'); END`,
    ]);
    vi.resetModules();
    process.env.TURSO_DATABASE_URL = url;
    const { getDb } = await import('../../lib/db');
    await expect(getDb()).rejects.toThrow('delete blocked');

    const raw = createClient({ url });
    openClients.push(raw);
    expect(await count(raw, 'schema_migrations')).toBe(0);
    await raw.execute(`DROP TRIGGER block_delete`);

    const db = await getDb();
    openClients.push(db);
    expect(await recorded(db)).toEqual(ALL_VERSIONS);
    expect(await columns(db, 'matches')).toContain('team1_player1');
  });
});
