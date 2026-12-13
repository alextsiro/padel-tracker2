import { createClient, type Client } from '@libsql/client';
import { backfillMatchPlayers } from './stats';

let _client: Client | null = null;
let _initPromise: Promise<void> | null = null;

function getClient(): Client {
  if (!_client) {
    _client = createClient({
      url: process.env.TURSO_DATABASE_URL ?? 'file:./data/padel.db',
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
      if (
        (await tableExists(client, 'matches')) &&
        !(await columnExists(client, 'matches', 'team1_player1'))
      ) {
        const statements = (await tableExists(client, 'match_players'))
          ? [`DELETE FROM match_players`, `DROP TABLE matches`]
          : [`DROP TABLE matches`];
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
          await client.execute(`
            INSERT OR IGNORE INTO match_players_new (id, match_id, user_id, team, position)
            SELECT id, match_id, user_id, team, 1 FROM match_players
          `);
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
    })();
  }
  return _initPromise;
}

export async function getDb(): Promise<Client> {
  await ensureInit();
  return getClient();
}
