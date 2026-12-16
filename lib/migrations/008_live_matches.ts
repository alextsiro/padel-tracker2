import type { Migration } from './types';

// Live matches (#188): the score of a match being played right now on a
// linked watch, so the other players' watches can show it read-only. It is
// separate from `matches` (finished results) and deleted when the match ends
// or is saved. Logic is in lib/live-matches.ts.
//
// live_matches
// - id: AUTOINCREMENT, so the id of an ended match is never handed out again
//   (a watch still holding it gets 404, not someone else's match).
// - scorer_id: the linked user of the scoring watch (users.id). Team 1 is the
//   scorer and the partner, team 2 the two opponents.
// - client_key: the watch's match key, 1 to 64 characters; the same value is
//   later sent as the match's idempotency key (matches.client_id). Unique per
//   scorer (idx_live_matches_scorer_key), so start/update is one upsert.
// - partner_id / partner_name, opponent1_id / opponent1_name,
//   opponent2_id / opponent2_name: the three other players. Each slot holds
//   either a user id or a guest name (exactly one of the two is set); guests
//   are stored as text only, no guest user row is created for a live match.
//   A guest slot never matches a user, so guests never see a live match.
// - state: the score as JSON text (written by #189), checked by json_valid.
// - created_at, updated_at: milliseconds since the epoch. A row whose
//   updated_at is older than LIVE_MATCH_STALE_MS is stale: it is no longer
//   listed or readable and is deleted by the cleanup.
//
// idx_live_matches_partner/opponent1/opponent2 make "live matches where user
// X is a player" cheap (one index lookup per slot, combined by SQLite's OR
// optimisation); idx_live_matches_updated makes "rows older than T" cheap.
//
// Every statement uses IF NOT EXISTS, so `up` can run again after a failure.
// Older builds ignore the table; rolling back needs no action.

const CREATE_LIVE_MATCHES = `CREATE TABLE IF NOT EXISTS live_matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scorer_id INTEGER NOT NULL,
  client_key TEXT NOT NULL CHECK(length(client_key) BETWEEN 1 AND 64),
  partner_id INTEGER,
  partner_name TEXT,
  opponent1_id INTEGER,
  opponent1_name TEXT,
  opponent2_id INTEGER,
  opponent2_name TEXT,
  state TEXT NOT NULL CHECK(json_valid(state)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK((partner_id IS NULL) <> (partner_name IS NULL)),
  CHECK((opponent1_id IS NULL) <> (opponent1_name IS NULL)),
  CHECK((opponent2_id IS NULL) <> (opponent2_name IS NULL)),
  FOREIGN KEY (scorer_id) REFERENCES users(id),
  FOREIGN KEY (partner_id) REFERENCES users(id),
  FOREIGN KEY (opponent1_id) REFERENCES users(id),
  FOREIGN KEY (opponent2_id) REFERENCES users(id)
)`;

export const liveMatches: Migration = {
  version: 8,
  name: 'live matches',

  async up(client) {
    for (const sql of [
      CREATE_LIVE_MATCHES,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_live_matches_scorer_key ON live_matches(scorer_id, client_key)`,
      `CREATE INDEX IF NOT EXISTS idx_live_matches_partner ON live_matches(partner_id)`,
      `CREATE INDEX IF NOT EXISTS idx_live_matches_opponent1 ON live_matches(opponent1_id)`,
      `CREATE INDEX IF NOT EXISTS idx_live_matches_opponent2 ON live_matches(opponent2_id)`,
      `CREATE INDEX IF NOT EXISTS idx_live_matches_updated ON live_matches(updated_at)`,
    ]) {
      await client.execute(sql);
    }
  },
};
