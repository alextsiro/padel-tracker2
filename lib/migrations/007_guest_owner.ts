import type { Client } from '@libsql/client';
import type { Migration } from './types';
import { columnExists } from './helpers';

// Adds users.guest_owner_id (#155): the account that created a guest player.
// Guests are scoped to their creator, so two accounts that each record
// "Guest 1" get two different players. It is NULL for registered accounts
// and for every guest that existed before this migration (those stay shared,
// as they were; claiming or merging them is not part of #155).
//
// users.username was UNIQUE, which makes a second "Guest 1" impossible.
// SQLite cannot drop a column constraint, so the table is rebuilt: the new
// table has no UNIQUE on username, and the unique index idx_users_username
// keeps names unique among rows without an owner (registered accounts and
// existing guests), exactly as before. Owned guests are unique per owner by
// their guest email (see guestEmailFor() in lib/players.ts).
//
// The rebuild runs through client.migrate(): one transaction with foreign
// keys switched off, so dropping the old table neither fails on nor deletes
// the matches, links and devices that reference users. Every row is copied
// with its id, and the AUTOINCREMENT counter is carried over, so ids are
// never reused. Either the whole rebuild commits or nothing changes.
//
// `up` returns early once the column exists. The first statement of the
// batch fails when another instance finished the rebuild in the meantime,
// so the batch never rebuilds an already rebuilt table (which would drop
// guest_owner_id values written since).

const USER_COLUMNS = 'id, username, email, password, is_guest, created_at, username_key';

const CREATE_USERS_NEW = `CREATE TABLE users_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  is_guest INTEGER NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  username_key TEXT,
  guest_owner_id INTEGER REFERENCES users(id)
)`;

/** Same trigger as migration 2; it is dropped with the old table. */
const KEY_REQUIRED_TRIGGER = `CREATE TRIGGER IF NOT EXISTS users_username_key_required
  BEFORE INSERT ON users
  WHEN NEW.username_key IS NULL
  BEGIN
    SELECT RAISE(ABORT, 'users.username_key is required');
  END`;

const STATEMENTS = [
  // Fails ("malformed JSON") only when users already has guest_owner_id.
  `SELECT json(name) FROM pragma_table_info('users') WHERE name = 'guest_owner_id'`,
  `DROP TABLE IF EXISTS users_new`,
  CREATE_USERS_NEW,
  `INSERT INTO users_new (${USER_COLUMNS}) SELECT ${USER_COLUMNS} FROM users`,
  `DELETE FROM sqlite_sequence WHERE name = 'users_new'`,
  `INSERT INTO sqlite_sequence (name, seq) SELECT 'users_new', seq FROM sqlite_sequence WHERE name = 'users'`,
  `DROP TABLE users`,
  `ALTER TABLE users_new RENAME TO users`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username) WHERE guest_owner_id IS NULL`,
  `CREATE INDEX IF NOT EXISTS idx_users_username_nocase ON users(username COLLATE NOCASE)`,
  `CREATE INDEX IF NOT EXISTS idx_users_username_key ON users(username_key)`,
  `CREATE INDEX IF NOT EXISTS idx_users_guest_owner ON users(guest_owner_id, username_key)`,
  KEY_REQUIRED_TRIGGER,
];

export const guestOwner: Migration = {
  version: 7,
  name: 'guest owner',

  async up(client: Client) {
    if (await columnExists(client, 'users', 'guest_owner_id')) return;
    try {
      await client.migrate(STATEMENTS);
    } catch (err) {
      // Another instance may have rebuilt the table meanwhile.
      if (!(await columnExists(client, 'users', 'guest_owner_id'))) throw err;
    }
  },
};
