import type { Client } from '@libsql/client';
import type { Migration } from './types';
import { columnExists } from './helpers';

// Adds matches.client_id, the idempotency key a client may send with a new
// match (#95): the `Idempotency-Key` header or the `client_id` body field of
// POST /api/matches. The watch app retries a submission when its Bluetooth
// link to the phone drops, and the key lets the server recognise the retry.
//
// Keys are scoped to the user who recorded the match, so the unique index is
// on (created_by, client_id). Matches without a key keep client_id NULL, and
// SQLite treats NULLs as distinct in a unique index, so they never collide.
// The index is what makes two concurrent submissions with the same key
// create one match: the second insert fails on it and recordMatch() returns
// the match the first one created.
//
// Both steps check or use IF NOT EXISTS, so `up` can run again after failing
// part way through.

const CLIENT_ID_INDEX = `CREATE UNIQUE INDEX IF NOT EXISTS idx_matches_client_id
  ON matches(created_by, client_id)`;

export const matchClientId: Migration = {
  version: 3,
  name: 'match client id',

  async up(client: Client) {
    if (!(await columnExists(client, 'matches', 'client_id'))) {
      try {
        await client.execute(`ALTER TABLE matches ADD COLUMN client_id TEXT`);
      } catch (err) {
        // Another instance starting at the same time may have added it
        // between the check and the ALTER; anything else is a real failure.
        if (!(await columnExists(client, 'matches', 'client_id'))) throw err;
      }
    }
    await client.execute(CLIENT_ID_INDEX);
  },
};
