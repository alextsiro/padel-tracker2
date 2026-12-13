import type { Migration } from './types';

// Watch pairing with a short code (#93), like a TV login: the device asks for
// a code, the user approves it while logged in, the device collects a token.
//
// device_pairings
// - device_code_hash: SHA-256 (hex) of the secret device code. The code
//   itself is never stored, so a leaked database cannot be used to collect
//   tokens.
// - user_code: the short code the user types. UNIQUE, so two live pairings
//   never share one; rows are deleted a day after they expire, which frees
//   the code again.
// - user_id: null until a user approves the pairing.
// - status: pending -> approved -> collected.
// - created_at, expires_at: milliseconds since the epoch, compared in SQL
//   against the time the app passes in.
//
// rate_limits: fixed-window counters, one row per key (for example
// "device-code:ip:1.2.3.4") and window start (milliseconds since the epoch).
//
// Every statement uses IF NOT EXISTS, so `up` can run again after a failure.

const CREATE_DEVICE_PAIRINGS = `CREATE TABLE IF NOT EXISTS device_pairings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_code_hash TEXT NOT NULL UNIQUE,
  user_code TEXT NOT NULL UNIQUE,
  user_id INTEGER,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'collected')),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id)
)`;

const CREATE_RATE_LIMITS = `CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (key, window_start)
)`;

export const devicePairing: Migration = {
  version: 3,
  name: 'device pairing',

  async up(client) {
    for (const sql of [
      CREATE_DEVICE_PAIRINGS,
      `CREATE INDEX IF NOT EXISTS idx_device_pairings_expires ON device_pairings(expires_at)`,
      CREATE_RATE_LIMITS,
      `CREATE INDEX IF NOT EXISTS idx_rate_limits_window ON rate_limits(window_start)`,
    ]) {
      await client.execute(sql);
    }
  },
};
