import type { Client } from '@libsql/client';
import type { Migration } from './types';
import { columnExists } from './helpers';
import { legacyNameKey } from '../players';

// Adds users.username_key, the name key every username lookup matches on
// (#81): legacyNameKey() of the username, so "Émile" and "émile" share a key.
// SQLite LOWER() folds only ASCII, so the key is computed in JavaScript and
// stored. There is no UNIQUE constraint on it, because existing databases may
// already hold users whose names differ only by case or spacing; lookups pick
// the lowest id among them instead.
//
// The stored keys are computed with legacyNameKey() as it is today. Lookups
// compute the key of the typed name with the current legacyNameKey(), so any
// change to legacyNameKey() needs a new migration that recomputes
// username_key for every user; otherwise old rows stop matching.
//
// Every step checks or only touches rows still missing their key, so `up` can
// run again after failing part way through.

/** Rows updated per write batch while filling the key. */
const FILL_BATCH = 200;

/**
 * Inserting a user without a key would make it invisible to every lookup,
 * so it fails loudly instead. Renames are not guarded: a rename may keep the
 * same key ("guesty" to "Guesty"), and the only rename (claiming a guest at
 * registration) sets the key itself.
 */
const KEY_REQUIRED_TRIGGER = `CREATE TRIGGER IF NOT EXISTS users_username_key_required
  BEFORE INSERT ON users
  WHEN NEW.username_key IS NULL
  BEGIN
    SELECT RAISE(ABORT, 'users.username_key is required');
  END`;

async function fillMissingKeys(client: Client): Promise<void> {
  const { rows } = await client.execute(`SELECT id, username FROM users WHERE username_key IS NULL`);
  for (let i = 0; i < rows.length; i += FILL_BATCH) {
    await client.batch(
      rows.slice(i, i + FILL_BATCH).map((r) => ({
        sql: `UPDATE users SET username_key = ? WHERE id = ?`,
        args: [legacyNameKey(String(r.username)), Number(r.id)],
      })),
      'write'
    );
  }
}

export const usernameKey: Migration = {
  version: 2,
  name: 'username key',

  async up(client) {
    if (!(await columnExists(client, 'users', 'username_key'))) {
      try {
        await client.execute(`ALTER TABLE users ADD COLUMN username_key TEXT`);
      } catch (err) {
        // Another instance starting at the same time may have added it
        // between the check and the ALTER; anything else is a real failure.
        if (!(await columnExists(client, 'users', 'username_key'))) throw err;
      }
    }
    // The guard goes in before the fill, so a row inserted meanwhile by an
    // older app instance cannot slip in after the fill with no key.
    await client.execute(KEY_REQUIRED_TRIGGER);
    await client.execute(`CREATE INDEX IF NOT EXISTS idx_users_username_key ON users(username_key)`);
    await fillMissingKeys(client);
  },
};
