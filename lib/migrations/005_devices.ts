import type { Migration } from './types';

// One row per device token handed out by watch pairing (#109), so a user can
// see which watches are paired and revoke one without rotating JWT_SECRET.
//
// devices
// - id: random UUID, also the token's `jti` claim. withAuth looks the row up
//   for every request made with a device token and refuses the token when
//   the row is gone (revoked, or expired and cleaned up) or belongs to
//   another user.
// - user_id: the user who approved the pairing.
// - created_at, expires_at: milliseconds since the epoch; expires_at matches
//   the token's `exp` (180 days). Rows are deleted some time after expiring.
// - last_seen_at: last authenticated request with the token, null until the
//   first one. Written at most every few minutes (lib/devices.ts).
//
// Revoking deletes the row. Device tokens issued before this migration have
// no `jti` and no row, so they are refused and the watch has to pair again.
//
// Every statement uses IF NOT EXISTS, so `up` can run again after a failure.

const CREATE_DEVICES = `CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen_at INTEGER,
  FOREIGN KEY (user_id) REFERENCES users(id)
)`;

export const devices: Migration = {
  version: 5,
  name: 'devices',

  async up(client) {
    for (const sql of [
      CREATE_DEVICES,
      `CREATE INDEX IF NOT EXISTS idx_devices_user ON devices(user_id)`,
      `CREATE INDEX IF NOT EXISTS idx_devices_expires ON devices(expires_at)`,
    ]) {
      await client.execute(sql);
    }
  },
};
