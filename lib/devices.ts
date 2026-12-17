import type { Client } from '@libsql/client';
import type { JWTPayload } from './auth';

// Paired devices (#109): every device token handed out by watch pairing has a
// row in `devices` (migration 5) whose id is the token's `jti`. withAuth
// accepts a device token only while its row exists, so deleting the row
// revokes the token at once. Web session tokens have no row and are not
// affected.

/** last_seen_at is written at most once per this many milliseconds per device. */
export const LAST_SEEN_INTERVAL_MS = 5 * 60 * 1000;
/** Expired device rows are kept this long (listed no more), then deleted. */
const DEVICE_RETENTION_MS = 24 * 60 * 60 * 1000;
/** Longest id accepted from a URL; ids are UUIDs (36 characters). */
const MAX_DEVICE_ID_LENGTH = 64;

export interface Device {
  id: string;
  /** ISO 8601 timestamps. */
  created_at: string;
  expires_at: string;
  /** Null until the device's first authenticated request. */
  last_seen_at: string | null;
}

/**
 * Statements that record a new device for `userId` with id `id`, inserted
 * only while the pairing `pairingId` is still approved and unexpired. Run in
 * the same write batch as the update that marks the pairing collected (see
 * collectDeviceToken in lib/device-pairing.ts), so exactly one row is
 * written per collected pairing. Also deletes device rows that expired more
 * than a day ago.
 */
export function recordDeviceStatements(
  id: string,
  userId: number,
  pairingId: number,
  now: number,
  expiresAt: number
) {
  return [
    {
      sql: `DELETE FROM devices WHERE expires_at < ?`,
      args: [now - DEVICE_RETENTION_MS],
    },
    {
      sql: `INSERT INTO devices (id, user_id, created_at, expires_at)
            SELECT ?, ?, ?, ? FROM device_pairings
            WHERE id = ? AND status = 'approved' AND expires_at > ?`,
      args: [id, userId, now, expiresAt, pairingId, now],
    },
  ];
}

/**
 * Whether a verified device token may be used: its `devices` row exists,
 * belongs to the token's user and has not expired. Tokens issued before #109
 * carry no `jti` and are refused, so those watches have to pair again.
 * Records the request as last seen, but writes at most once per
 * LAST_SEEN_INTERVAL_MS so frequent requests cost one indexed read. A failing
 * last-seen write is logged and does not refuse the device.
 */
export async function isDeviceActive(db: Client, user: JWTPayload, now: number = Date.now()): Promise<boolean> {
  if (typeof user.jti !== 'string' || !user.jti) return false;
  const { rows } = await db.execute({
    sql: `SELECT user_id, expires_at, last_seen_at FROM devices WHERE id = ?`,
    args: [user.jti],
  });
  const row = rows[0];
  if (!row || Number(row.user_id) !== user.userId || Number(row.expires_at) <= now) return false;

  const lastSeen = row.last_seen_at === null ? null : Number(row.last_seen_at);
  if (lastSeen === null || now - lastSeen >= LAST_SEEN_INTERVAL_MS) {
    // Conditional, so of concurrent requests only one writes. The write is
    // bookkeeping: if it fails, log it (never the token) and let the
    // request through, since the device was found active above (#133).
    try {
      await db.execute({
        sql: `UPDATE devices SET last_seen_at = ?
              WHERE id = ? AND (last_seen_at IS NULL OR last_seen_at <= ?)`,
        args: [now, user.jti, now - LAST_SEEN_INTERVAL_MS],
      });
    } catch (error) {
      console.error('Could not record device last seen:', error);
    }
  }
  return true;
}

const iso = (ms: number) => new Date(ms).toISOString();

/** The user's unexpired devices, newest first. */
export async function listDevices(db: Client, userId: number, now: number = Date.now()): Promise<Device[]> {
  const { rows } = await db.execute({
    sql: `SELECT id, created_at, expires_at, last_seen_at FROM devices
          WHERE user_id = ? AND expires_at > ?
          ORDER BY created_at DESC, id`,
    args: [userId, now],
  });
  return rows.map((r) => ({
    id: String(r.id),
    created_at: iso(Number(r.created_at)),
    expires_at: iso(Number(r.expires_at)),
    last_seen_at: r.last_seen_at === null ? null : iso(Number(r.last_seen_at)),
  }));
}

/**
 * Revoke one of the user's devices by deleting its row; its token stops
 * working on the next request. Returns false when no device of this user has
 * that id, so another user's devices look the same as unknown ones.
 */
export async function revokeDevice(db: Client, userId: number, id: string): Promise<boolean> {
  if (!id || id.length > MAX_DEVICE_ID_LENGTH) return false;
  const res = await db.execute({
    sql: `DELETE FROM devices WHERE id = ? AND user_id = ?`,
    args: [id, userId],
  });
  return res.rowsAffected === 1;
}

/**
 * Whether `userId` has at least one linked watch: an unexpired `devices` row
 * (#190). Uses the user_id index.
 */
export async function hasActiveDevice(db: Client, userId: number, now: number = Date.now()): Promise<boolean> {
  const { rows } = await db.execute({
    sql: `SELECT 1 FROM devices WHERE user_id = ? AND expires_at > ? LIMIT 1`,
    args: [userId, now],
  });
  return rows.length > 0;
}
