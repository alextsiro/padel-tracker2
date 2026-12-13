import type { Client } from '@libsql/client';
import type { Migration } from './types';
import { columnExists, indexExists, tableExists } from './helpers';

// The schema as it was before versioned migrations. Databases created by
// older code can be at any earlier state, so `up` runs the legacy upgrade
// steps that used to run on every start and creates whatever is missing.
// Every step checks before it changes anything, so `up` can run again after
// a failure part way through.

const CREATE_USERS = `CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  is_guest INTEGER NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
)`;

const CREATE_MATCHES = `CREATE TABLE IF NOT EXISTS matches (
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

const MATCH_PLAYERS_COLUMNS = `(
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

const INDEXES = [
  ['idx_users_username_nocase', `CREATE INDEX IF NOT EXISTS idx_users_username_nocase ON users(username COLLATE NOCASE)`],
  ['idx_match_players_user', `CREATE INDEX IF NOT EXISTS idx_match_players_user ON match_players(user_id)`],
  ['idx_match_players_match', `CREATE INDEX IF NOT EXISTS idx_match_players_match ON match_players(match_id)`],
] as const;

/**
 * Drop a legacy matches table (no team1_player1). Legacy matches cannot be
 * converted, so any match_players links go with them. The clear and the drop
 * run in one batch so a failure leaves the old schema untouched. IF EXISTS:
 * another instance starting at the same time may have dropped it.
 */
async function dropLegacyMatches(client: Client): Promise<void> {
  if (!(await tableExists(client, 'matches')) || (await columnExists(client, 'matches', 'team1_player1'))) {
    return;
  }
  const statements = (await tableExists(client, 'match_players'))
    ? [`DELETE FROM match_players`, `DROP TABLE IF EXISTS matches`]
    : [`DROP TABLE IF EXISTS matches`];
  await client.batch(statements, 'write');
}

/** Add is_guest to a users table created before guests existed. */
async function addIsGuest(client: Client): Promise<void> {
  if (!(await columnExists(client, 'users', 'is_guest'))) {
    await client.execute(`ALTER TABLE users ADD COLUMN is_guest INTEGER NOT NULL DEFAULT 0`);
  }
}

/**
 * Rebuild a match_players table without position, adding position and the
 * unique constraints. Players of each (match, team) are numbered 1 and 2 by
 * id. The old table had no unique constraints, so rows that cannot fit the
 * new ones are dropped on purpose, keeping the lowest id:
 * - a user linked to the same match more than once keeps only the first row;
 * - a team with more than two players keeps only its first two rows.
 * Duplicates are removed before numbering, so a duplicate never takes a slot.
 */
async function addMatchPlayersPosition(client: Client): Promise<void> {
  if (await columnExists(client, 'match_players', 'position')) return;
  await client.execute(`CREATE TABLE match_players_new ${MATCH_PLAYERS_COLUMNS}`);
  const before = await client.execute(`SELECT COUNT(*) AS n FROM match_players`);
  const copied = await client.execute(`
    INSERT INTO match_players_new (id, match_id, user_id, team, position)
    SELECT id, match_id, user_id, team, position FROM (
      SELECT id, match_id, user_id, team,
        ROW_NUMBER() OVER (PARTITION BY match_id, team ORDER BY id) AS position
      FROM match_players
      WHERE id IN (SELECT MIN(id) FROM match_players GROUP BY match_id, user_id)
    )
    WHERE position <= 2
  `);
  const dropped = Number(before.rows[0].n) - copied.rowsAffected;
  if (dropped > 0) {
    console.warn(
      `match_players upgrade dropped ${dropped} row(s): duplicate user in a match or more than two players in a team`
    );
  }
  await client.execute(`DROP TABLE match_players`);
  await client.execute(`ALTER TABLE match_players_new RENAME TO match_players`);
}

export const initialSchema: Migration = {
  version: 1,
  name: 'initial schema',

  async isApplied(client) {
    return (
      (await columnExists(client, 'users', 'is_guest')) &&
      (await columnExists(client, 'matches', 'team1_player1')) &&
      (await columnExists(client, 'match_players', 'position')) &&
      (await Promise.all(INDEXES.map(([name]) => indexExists(client, name)))).every(Boolean)
    );
  },

  async up(client) {
    await dropLegacyMatches(client);
    // Create missing tables before the rebuild below: renaming
    // match_players_new fails while its foreign keys name a missing table.
    await client.batch(
      [CREATE_USERS, CREATE_MATCHES, `CREATE TABLE IF NOT EXISTS match_players ${MATCH_PLAYERS_COLUMNS}`],
      'write'
    );
    await addIsGuest(client);
    await addMatchPlayersPosition(client);
    await client.batch(
      INDEXES.map(([, sql]) => sql),
      'write'
    );
  },
};
