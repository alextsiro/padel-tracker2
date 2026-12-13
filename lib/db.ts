import { createClient, type Client } from '@libsql/client';
import { backfillMatchPlayers } from './stats';
import { ensureLocalDbDir } from './db-path';

let _client: Client | null = null;
let _initPromise: Promise<void> | null = null;

function getClient(): Client {
  if (!_client) {
    const url = process.env.TURSO_DATABASE_URL ?? 'file:./data/padel.db';
    ensureLocalDbDir(url);
    _client = createClient({
      url,
      authToken: process.env.TURSO_AUTH_TOKEN,
    });
  }
  return _client;
}

async function columnExists(client: Client, table: string, column: string): Promise<boolean> {
  const info = await client.execute(`PRAGMA table_info(${table})`);
  return info.rows.some((r) => String(r.name) === column);
}

async function tableExists(client: Client, table: string): Promise<boolean> {
  const res = await client.execute({
    sql: `SELECT name FROM sqlite_master WHERE type='table' AND name=?`,
    args: [table],
  });
  return res.rows.length > 0;
}

function ensureInit(): Promise<void> {
  if (!_initPromise) {
    const client = getClient();
    _initPromise = (async () => {
      // Migrate: drop legacy matches table if it has the old schema. Legacy
      // matches cannot be converted, so any match_players links go with them.
      // Errors propagate: a failed drop must not leave the old schema in place.
      // IF EXISTS: another instance starting at the same time may have dropped it.
      if (
        (await tableExists(client, 'matches')) &&
        !(await columnExists(client, 'matches', 'team1_player1'))
      ) {
        const statements = (await tableExists(client, 'match_players'))
          ? [`DELETE FROM match_players`, `DROP TABLE IF EXISTS matches`]
          : [`DROP TABLE IF EXISTS matches`];
        await client.batch(statements, 'write');
      }

      await client.batch(
        [
          `CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT UNIQUE NOT NULL,
          email TEXT UNIQUE NOT NULL,
          password TEXT NOT NULL,
          is_guest INTEGER NOT NULL DEFAULT 0,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`,
          `CREATE TABLE IF NOT EXISTS matches (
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
        )`,
          `CREATE TABLE IF NOT EXISTS match_players (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          match_id INTEGER NOT NULL,
          user_id INTEGER NOT NULL,
          team INTEGER NOT NULL CHECK(team IN (1, 2)),
          position INTEGER NOT NULL DEFAULT 1 CHECK(position IN (1, 2)),
          FOREIGN KEY (match_id) REFERENCES matches(id),
          FOREIGN KEY (user_id) REFERENCES users(id),
          UNIQUE(match_id, user_id),
          UNIQUE(match_id, team, position)
        )`,
        ],
        'write'
      );

      // Add is_guest to existing users tables
      if (!(await columnExists(client, 'users', 'is_guest'))) {
        await client.execute(
          `ALTER TABLE users ADD COLUMN is_guest INTEGER NOT NULL DEFAULT 0`
        );
      }

      // Upgrade match_players with position + unique constraints if needed
      if (await tableExists(client, 'match_players')) {
        const hasPosition = await columnExists(client, 'match_players', 'position');
        if (!hasPosition) {
          await client.execute(`
            CREATE TABLE match_players_new (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              match_id INTEGER NOT NULL,
              user_id INTEGER NOT NULL,
              team INTEGER NOT NULL CHECK(team IN (1, 2)),
              position INTEGER NOT NULL DEFAULT 1 CHECK(position IN (1, 2)),
              FOREIGN KEY (match_id) REFERENCES matches(id),
              FOREIGN KEY (user_id) REFERENCES users(id),
              UNIQUE(match_id, user_id),
              UNIQUE(match_id, team, position)
            )
          `);
          // Number the players of each (match, team) 1 and 2 by id. The old table
          // had no unique constraints, so rows that cannot fit the new ones are
          // dropped on purpose, keeping the lowest id:
          // - a user linked to the same match more than once keeps only the first row;
          // - a team with more than two players keeps only its first two rows.
          // Duplicates are removed before numbering, so a duplicate never takes a slot.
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
      }

      await client.execute(
        `CREATE INDEX IF NOT EXISTS idx_users_username_nocase ON users(username COLLATE NOCASE)`
      );
      await client.execute(
        `CREATE INDEX IF NOT EXISTS idx_match_players_user ON match_players(user_id)`
      );
      await client.execute(
        `CREATE INDEX IF NOT EXISTS idx_match_players_match ON match_players(match_id)`
      );

      // Link any legacy free-text matches to user rows
      try {
        await backfillMatchPlayers(client);
      } catch (err) {
        console.error('match_players backfill failed:', err);
      }
    })().catch((err: unknown) => {
      // Do not cache the failure: the next getDb() call retries with a new
      // client. Close this one so retries do not leak connections. No caller
      // holds it, because getDb() only returns the client after init succeeds.
      _initPromise = null;
      if (_client === client) _client = null;
      client.close();
      throw err;
    });
  }
  return _initPromise;
}

export async function getDb(): Promise<Client> {
  await ensureInit();
  return getClient();
}
