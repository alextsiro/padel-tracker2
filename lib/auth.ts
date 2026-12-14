import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';

/** Minimum length for JWT_SECRET in production (32 chars, at least 256 bits for HS256). */
export const MIN_SECRET_LENGTH = 32;

// Survives module re-evaluation during dev hot reload, so sessions stay valid
// until the process restarts.
const globalForAuth = globalThis as typeof globalThis & { __padelDevJwtSecret?: Uint8Array };

function randomDevSecret(): Uint8Array {
  if (!globalForAuth.__padelDevJwtSecret) {
    globalForAuth.__padelDevJwtSecret = crypto.getRandomValues(new Uint8Array(32));
    if (process.env.NODE_ENV !== 'test') {
      console.warn(
        'JWT_SECRET is not set; using a random per-process secret. Sessions end when the server restarts.'
      );
    }
  }
  return globalForAuth.__padelDevJwtSecret;
}

/**
 * Returns the key used to sign and verify session tokens. Read lazily (at
 * sign/verify time, not at import) so `next build` does not need the secret.
 *
 * - Production: JWT_SECRET is required and must be at least 32 characters.
 * - Elsewhere: JWT_SECRET if set, otherwise a random per-process secret.
 */
export function getJwtSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'production') {
    if (!secret) {
      throw new Error('JWT_SECRET must be set in production.');
    }
    if (secret.length < MIN_SECRET_LENGTH) {
      throw new Error(`JWT_SECRET must be at least ${MIN_SECRET_LENGTH} characters in production.`);
    }
  }
  return secret ? new TextEncoder().encode(secret) : randomDevSecret();
}

export interface JWTPayload {
  userId: number;
  username: string;
  email: string;
  /** True on tokens issued to a paired device (see signDeviceToken). */
  device?: boolean;
  /**
   * On device tokens: the id of the token's `devices` row (lib/devices.ts).
   * Device tokens issued before #109 have none and are refused.
   */
  jti?: string;
}

/** Lifetime of a device token: a watch cannot log in again by itself. */
export const DEVICE_TOKEN_LIFETIME = '180d';
/** DEVICE_TOKEN_LIFETIME in milliseconds, for the `devices` row. */
export const DEVICE_TOKEN_LIFETIME_MS = 180 * 24 * 60 * 60 * 1000;

export async function signToken(payload: JWTPayload): Promise<string> {
  return await new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('7d')
    .sign(getJwtSecret());
}

/**
 * A long-lived bearer token for a paired device (#93), carrying
 * `device: true` so it can be told apart from a 7-day web session. `jti` is
 * the id of the device's `devices` row, which withAuth checks (#109).
 * `expiresAt` (milliseconds since the epoch) defaults to
 * DEVICE_TOKEN_LIFETIME from now.
 */
export async function signDeviceToken(
  payload: Omit<JWTPayload, 'device' | 'jti'>,
  options: { jti: string; expiresAt?: number }
): Promise<string> {
  const jwt = new SignJWT({ ...payload, device: true }).setProtectedHeader({ alg: 'HS256' }).setJti(options.jti);
  return await jwt
    .setExpirationTime(options.expiresAt === undefined ? DEVICE_TOKEN_LIFETIME : Math.floor(options.expiresAt / 1000))
    .sign(getJwtSecret());
}

export async function verifyToken(token: string): Promise<JWTPayload | null> {
  // Outside the try so a missing or weak secret fails loudly instead of
  // looking like an invalid token.
  const secret = getJwtSecret();
  try {
    const { payload } = await jwtVerify(token, secret);
    return payload as unknown as JWTPayload;
  } catch {
    return null;
  }
}

/**
 * The web session from the `auth_token` cookie, for pages. Device tokens are
 * only handed to watches as bearer tokens, so one found in the cookie is
 * ignored rather than checked against the `devices` table.
 */
export async function getSession(): Promise<JWTPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get('auth_token')?.value;
  if (!token) return null;
  const session = await verifyToken(token);
  return session?.device ? null : session;
}
