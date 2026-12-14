import { createHash, randomBytes, randomUUID } from 'crypto';
import type { Client } from '@libsql/client';
import { DEVICE_TOKEN_LIFETIME_MS, signDeviceToken } from './auth';
import { rateLimitKey } from './client-ip';
import { recordDeviceStatements } from './devices';
import { hitRateLimit } from './rate-limit';

// Watch pairing with a short code (#93), the OAuth device authorization flow
// in small: the device asks for a code (createPairing), the user approves the
// short code while logged in (approvePairing), and the device polls until it
// collects a long-lived token (collectDeviceToken). Tables: migration 3
// (device_pairings.last_polled_at: migration 6).
// Each collected token is recorded as a device (lib/devices.ts, migration 5).

/** Seconds a pairing stays valid. */
export const PAIRING_EXPIRES_IN = 600;
/** Seconds the device should wait between token polls. */
export const PAIRING_POLL_INTERVAL = 5;
/**
 * Shortest gap between two accepted token polls of one pairing: the interval
 * less one second, so network jitter between polls sent `interval` apart
 * does not trip it. A faster poll gets `slow_down` (RFC 8628).
 */
export const PAIRING_MIN_POLL_GAP_MS = (PAIRING_POLL_INTERVAL - 1) * 1000;
/** Web page where the user types the code. */
export const VERIFICATION_PATH = '/link';

/**
 * 32 characters without look-alikes: no 0/O and no 1/I. 32 divides 256, so
 * mapping a random byte with `% 32` has no bias.
 */
export const USER_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const USER_CODE_LENGTH = 6;

/**
 * Pairing codes one client may request per 10-minute window. A client is
 * one IPv4 address (also when it reaches the app as NAT64 or another
 * IPv4-embedding IPv6 form) or one IPv6 /64 (see rateLimitKey in
 * lib/client-ip.ts).
 */
export const CODE_RATE_LIMIT = 10;
/**
 * Pairing codes all callers without a known IP may request together per
 * 10-minute window. Only a misconfigured proxy setup (#110) reaches this
 * bucket. It is generous so that a club pairing many watches at once is not
 * stopped: 100 codes in 10 minutes is far more than people pair by hand. It
 * still bounds the rows that callers with no IP can add: pairings are kept
 * for a day after they expire, so those callers together leave at most
 * about 100 * 6 * 24 = 14,400 pending rows (a few MB), where without it
 * there is no limit at all. Callers with a known IP are not counted here;
 * each of them is held to CODE_RATE_LIMIT instead.
 */
export const SITE_CODE_RATE_LIMIT = 100;
/** Approval attempts (right or wrong) one user may make per 10-minute window. */
export const APPROVE_RATE_LIMIT = 10;

/** Expired pairings are kept this long, so a late poll still gets 410, then deleted. */
const PAIRING_RETENTION_MS = 24 * 60 * 60 * 1000;
/** Attempts at a user code not already in use before giving up. */
const USER_CODE_ATTEMPTS = 5;

/** A short code from a cryptographically secure source. */
export function generateUserCode(): string {
  return Array.from(randomBytes(USER_CODE_LENGTH), (b) => USER_CODE_ALPHABET[b % USER_CODE_ALPHABET.length]).join('');
}

/** The secret the device keeps: 32 random bytes, base64url. */
export function generateDeviceCode(): string {
  return randomBytes(32).toString('base64url');
}

/** Only this hash of the device code is stored. */
export function hashDeviceCode(deviceCode: string): string {
  return createHash('sha256').update(deviceCode).digest('hex');
}

/**
 * The code as typed: case, spaces and dashes are ignored. Returns null when
 * it cannot be a user code.
 */
export function normalizeUserCode(input: string): string | null {
  const code = input.replace(/[\s-]/g, '').toUpperCase();
  if (code.length !== USER_CODE_LENGTH) return null;
  return [...code].every((c) => USER_CODE_ALPHABET.includes(c)) ? code : null;
}

export interface Pairing {
  device_code: string;
  user_code: string;
  verification_path: string;
  expires_in: number;
  interval: number;
}

export type CreatePairingResult = { ok: true; pairing: Pairing } | { ok: false; retryAfter: number };

let warnedNoClientIp = false;

function isUserCodeConflict(err: unknown): boolean {
  return err instanceof Error && err.message.includes('device_pairings.user_code');
}

/**
 * Start a pairing for a device. Rate-limited per client: `clientIp` (from
 * lib/client-ip.ts) is keyed with rateLimitKey, so one IPv6 /64 counts as
 * one client. When the IP is unknown (null) the per-IP limit is replaced by
 * one site-wide bucket with the much higher SITE_CODE_RATE_LIMIT, rather
 * than the per-IP limit that a single client could use up for everyone; a
 * warning is logged once so the operator can fix TRUSTED_PROXY_HOPS or the
 * proxy. `newUserCode` is replaceable for tests.
 */
export async function createPairing(
  db: Client,
  clientIp: string | null,
  now: number = Date.now(),
  newUserCode: () => string = generateUserCode
): Promise<CreatePairingResult> {
  if (clientIp === null && !warnedNoClientIp) {
    warnedNoClientIp = true;
    console.warn(
      'Device pairing: no client IP in the proxy headers, so codes are limited only site-wide ' +
        `(${SITE_CODE_RATE_LIMIT} per 10 minutes for all such callers). ` +
        'Check TRUSTED_PROXY_HOPS and the reverse proxy (see docs/agents/INSTRUCTIONS.md).'
    );
  }
  const limit =
    clientIp === null
      ? await hitRateLimit(db, 'device-code:site', SITE_CODE_RATE_LIMIT, now)
      : await hitRateLimit(db, `device-code:ip:${rateLimitKey(clientIp)}`, CODE_RATE_LIMIT, now);
  if (!limit.allowed) return { ok: false, retryAfter: limit.retryAfter };

  await db.execute({
    sql: `DELETE FROM device_pairings WHERE expires_at < ?`,
    args: [now - PAIRING_RETENTION_MS],
  });

  const deviceCode = generateDeviceCode();
  for (let attempt = 1; ; attempt++) {
    const userCode = newUserCode();
    try {
      await db.execute({
        sql: `INSERT INTO device_pairings (device_code_hash, user_code, status, created_at, expires_at)
              VALUES (?, ?, 'pending', ?, ?)`,
        args: [hashDeviceCode(deviceCode), userCode, now, now + PAIRING_EXPIRES_IN * 1000],
      });
      return {
        ok: true,
        pairing: {
          device_code: deviceCode,
          user_code: userCode,
          verification_path: VERIFICATION_PATH,
          expires_in: PAIRING_EXPIRES_IN,
          interval: PAIRING_POLL_INTERVAL,
        },
      };
    } catch (err) {
      // The short code is already taken by another pairing: draw again.
      if (!isUserCodeConflict(err) || attempt >= USER_CODE_ATTEMPTS) throw err;
    }
  }
}

export type ApproveResult =
  | { status: 'approved' }
  /** Unknown, malformed or expired code. */
  | { status: 'not_found' }
  /** The code was already approved (by anyone). */
  | { status: 'already_used' }
  | { status: 'rate_limited'; retryAfter: number };

/**
 * Link the pairing with `userCode` to `userId`. Every attempt counts toward
 * the user's rate limit, so codes cannot be guessed by trying many. The
 * update is conditional on the pairing still being pending and unexpired,
 * so two approvals of the same code cannot both succeed.
 */
export async function approvePairing(
  db: Client,
  userId: number,
  userCodeInput: string,
  now: number = Date.now()
): Promise<ApproveResult> {
  const limit = await hitRateLimit(db, `device-approve:user:${userId}`, APPROVE_RATE_LIMIT, now);
  if (!limit.allowed) return { status: 'rate_limited', retryAfter: limit.retryAfter };

  const userCode = normalizeUserCode(userCodeInput);
  if (!userCode) return { status: 'not_found' };

  const res = await db.execute({
    sql: `UPDATE device_pairings SET user_id = ?, status = 'approved'
          WHERE user_code = ? AND status = 'pending' AND expires_at > ?`,
    args: [userId, userCode, now],
  });
  if (res.rowsAffected === 1) return { status: 'approved' };

  const { rows } = await db.execute({
    sql: `SELECT expires_at FROM device_pairings WHERE user_code = ?`,
    args: [userCode],
  });
  if (rows.length === 0 || Number(rows[0].expires_at) <= now) return { status: 'not_found' };
  return { status: 'already_used' };
}

export type CollectResult =
  | { status: 'ok'; token: string; username: string }
  /** Not approved yet: poll again after `interval` seconds. */
  | { status: 'pending' }
  /** Polled sooner than PAIRING_MIN_POLL_GAP_MS after the last accepted poll. */
  | { status: 'slow_down' }
  /** Expired, or the token was already collected. */
  | { status: 'gone' }
  | { status: 'not_found' };

/**
 * Hand out the device token once the pairing is approved. A live pairing
 * polled again sooner than PAIRING_MIN_POLL_GAP_MS after its last accepted
 * poll gets `slow_down` and changes nothing; the check and the new poll time
 * are one conditional update, so of two concurrent polls only one passes.
 * The token is
 * signed first and returned only if the write batch that records the device
 * and marks the pairing collected changed the pairing. The batch is one
 * transaction and both statements require the pairing to be approved, so of
 * two concurrent polls only one gets the token and one device row is written.
 */
export async function collectDeviceToken(
  db: Client,
  deviceCode: string,
  now: number = Date.now()
): Promise<CollectResult> {
  const { rows } = await db.execute({
    sql: `SELECT p.id, p.status, p.expires_at, u.id AS user_id, u.username, u.email
          FROM device_pairings p LEFT JOIN users u ON u.id = p.user_id -- null until approved
          WHERE p.device_code_hash = ?`,
    args: [hashDeviceCode(deviceCode)],
  });
  const row = rows[0];
  if (!row) return { status: 'not_found' };
  if (Number(row.expires_at) <= now || row.status === 'collected') return { status: 'gone' };

  const pairingId = Number(row.id);
  const paced = await db.execute({
    sql: `UPDATE device_pairings SET last_polled_at = ?
          WHERE id = ? AND (last_polled_at IS NULL OR last_polled_at <= ?)`,
    args: [now, pairingId, now - PAIRING_MIN_POLL_GAP_MS],
  });
  if (paced.rowsAffected !== 1) return { status: 'slow_down' };
  if (row.status === 'pending') return { status: 'pending' };

  const username = String(row.username);
  const userId = Number(row.user_id);
  const deviceId = randomUUID();
  const expiresAt = now + DEVICE_TOKEN_LIFETIME_MS;
  const token = await signDeviceToken(
    { userId, username, email: String(row.email) },
    { jti: deviceId, expiresAt }
  );
  const results = await db.batch(
    [
      ...recordDeviceStatements(deviceId, userId, pairingId, now, expiresAt),
      {
        sql: `UPDATE device_pairings SET status = 'collected'
              WHERE id = ? AND status = 'approved' AND expires_at > ?`,
        args: [pairingId, now],
      },
    ],
    'write'
  );
  if (results[results.length - 1].rowsAffected !== 1) return { status: 'gone' };
  return { status: 'ok', token, username };
}
