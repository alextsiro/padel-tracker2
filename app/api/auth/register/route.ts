import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { getDb } from '@/lib/db';
import { getJwtSecret, signToken } from '@/lib/auth';
import { GUEST_EMAIL_DOMAIN, isGuestEmail, legacyNameKey, nameLengthError, normalizeUsername } from '@/lib/players';

export async function POST(req: NextRequest) {
  try {
    // A body that is not JSON is a client error, not a server error.
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }
    // Valid JSON that is not an object (null, a string, a number, an array)
    // has no fields to read; reject it the same way, as POST /api/users does.
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }
    // The fields are typed as strings below, so check that at runtime: a
    // number or object would otherwise reach bcrypt or SQL and return 500.
    for (const field of ['username', 'email', 'password'] as const) {
      const value = (body as Record<string, unknown>)[field];
      if (value !== undefined && typeof value !== 'string') {
        return NextResponse.json({ error: `${field} must be a string` }, { status: 400 });
      }
    }
    const { username: rawUsername, email, password } = body as { username?: string; email?: string; password?: string };

    if (!rawUsername || !email || !password) {
      return NextResponse.json({ error: 'All fields are required' }, { status: 400 });
    }

    // The same rules as player names: trimmed, inner whitespace collapsed,
    // 2 to 40 characters. The normalised name is the one stored.
    const username = normalizeUsername(rawUsername);
    const usernameError = nameLengthError(username, 'Username');
    if (usernameError) {
      return NextResponse.json({ error: usernameError }, { status: 400 });
    }

    if (password.length < 6) {
      return NextResponse.json({ error: 'Password must be at least 6 characters' }, { status: 400 });
    }

    // Guest players get synthetic addresses on this domain. An account
    // holding one would block that guest from ever being created (#179).
    if (isGuestEmail(email)) {
      return NextResponse.json(
        { error: `Email addresses at ${GUEST_EMAIL_DOMAIN} are reserved for guest players` },
        { status: 400 }
      );
    }

    // Fail on a misconfigured secret before writing, so no account is
    // created for a request that then returns 500.
    getJwtSecret();

    const db = await getDb();

    const emailTaken = await db.execute({
      sql: `SELECT id FROM users WHERE LOWER(email) = LOWER(?)`,
      args: [email],
    });
    if (emailTaken.rows.length > 0) {
      return NextResponse.json({ error: 'Username or email already taken' }, { status: 409 });
    }

    // Names match by the same Unicode-aware key as every player lookup
    // (legacyNameKey), so "émile" is taken when "Émile" exists. Any full
    // account with the key blocks the name; otherwise the lowest-id guest
    // with it is claimed. Guests that belong to an account (#155) are
    // neither: they never block a name and are never claimed, so
    // registering as "Guest 1" does not take over anyone's guest matches.
    const usernameKey = legacyNameKey(username);
    const usernameTaken = await db.execute({
      sql: `SELECT id, COALESCE(is_guest, 0) as is_guest, ${RECORDERS} AS recorders FROM users u
            WHERE username_key = ? AND guest_owner_id IS NULL ORDER BY id`,
      args: [usernameKey],
    });

    if (usernameTaken.rows.some((r) => Number(r.is_guest) !== 1)) {
      return NextResponse.json({ error: 'Username or email already taken' }, { status: 409 });
    }
    const guestToClaim = usernameTaken.rows.length > 0 ? Number(usernameTaken.rows[0].id) : null;
    // A guest from before #155 that several accounts recorded matches with
    // is shared (the watch's "Guest 1" was one guest for everybody). Claiming
    // it would hand one person everyone's guest matches, so the name is
    // refused instead; a guest only one account played with can still be
    // claimed (#87).
    if (guestToClaim != null && Number(usernameTaken.rows[0].recorders) > 1) {
      return NextResponse.json({ error: SHARED_GUEST_ERROR }, { status: 409 });
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    let userId: number;

    if (guestToClaim != null) {
      userId = guestToClaim;
      // Claim the row only if it is still a guest: when two registrations
      // claim the same guest at once, the second must not overwrite the
      // email and password the first one set. It must also not take an
      // email (ignoring case) that another user got since the check above.
      //
      // Legacy data can hold two guests whose names differ only in case
      // ("ana" and "Ana"). Renaming the lowest-id one to the other's exact
      // name violates the case-sensitive UNIQUE on users.username; that is
      // a taken name (409), not a server error. The guests stay as they are
      // until they are merged (#62).
      let result;
      try {
        result = await db.execute({
          sql: `UPDATE users SET username = ?, username_key = ?, email = ?, password = ?, is_guest = 0
                WHERE id = ? AND is_guest = 1 AND guest_owner_id IS NULL
                  AND ${RECORDERS_OF_ID} <= 1
                  AND NOT EXISTS (SELECT 1 FROM users WHERE LOWER(email) = LOWER(?) AND id <> ?)`,
          args: [username, usernameKey, email, hashedPassword, userId, userId, email, userId],
        });
      } catch (error) {
        if (isUsernameUniqueViolation(error)) {
          return NextResponse.json({ error: 'Username or email already taken' }, { status: 409 });
        }
        throw error;
      }
      if (result.rowsAffected === 0) {
        return NextResponse.json({ error: 'Username or email already taken' }, { status: 409 });
      }
    } else {
      // Insert only if no user took the key or the email (ignoring case)
      // since the checks above, so two registrations of case variants
      // cannot both succeed, and the loser gets 409 rather than hitting
      // the case-sensitive UNIQUE constraint on email (500).
      const result = await db.execute({
        sql: `INSERT INTO users (username, username_key, email, password, is_guest)
              SELECT ?, ?, ?, ?, 0
              WHERE NOT EXISTS (
                SELECT 1 FROM users
                WHERE (username_key = ? AND guest_owner_id IS NULL) OR LOWER(email) = LOWER(?)
              )`,
        args: [username, usernameKey, email, hashedPassword, usernameKey, email],
      });
      if (result.rowsAffected === 0) {
        return NextResponse.json({ error: 'Username or email already taken' }, { status: 409 });
      }
      userId = Number(result.lastInsertRowid);
    }

    const token = await signToken({ userId, username, email });

    const response = NextResponse.json({ message: 'Account created successfully', username, userId, email, token }, { status: 201 });
    response.cookies.set('auth_token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 7,
      path: '/',
    });
    return response;
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/** How many accounts recorded matches that the user `u.id` played in. */
const RECORDERS = `(SELECT COUNT(DISTINCT m.created_by)
                    FROM match_players mp JOIN matches m ON m.id = mp.match_id
                    WHERE mp.user_id = u.id)`;

/** The same count for the user whose id is the next argument. */
const RECORDERS_OF_ID = `(SELECT COUNT(DISTINCT m.created_by)
                          FROM match_players mp JOIN matches m ON m.id = mp.match_id
                          WHERE mp.user_id = ?)`;

const SHARED_GUEST_ERROR =
  'This name belongs to a guest player that several accounts have played with, so it cannot be registered. Choose another username';

/** True for SQLite's UNIQUE constraint error on users.username. */
function isUsernameUniqueViolation(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed: users\.username\b/.test(error.message);
}
