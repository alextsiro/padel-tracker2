import { randomUUID } from 'crypto';
import bcrypt from 'bcryptjs';
import type { Client, InStatement } from '@libsql/client';

export type PlayerRef = {
  id: number;
  username: string;
  is_guest?: number | boolean;
};

export function normalizeUsername(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/**
 * The one key that matches player names everywhere: the name after
 * normalizeUsername() (trimmed, inner whitespace collapsed to one space), then
 * JavaScript toLowerCase(), which folds case for all of Unicode ("Ivy " and
 * "ivy" share a key, and so do "Émile" and "émile"). SQLite LOWER() only folds
 * ASCII, so the key is computed in JavaScript, never SQL.
 *
 * It is stored as users.username_key (migration 002), which must be set on
 * every insert of a user and every rename; live lookups match on that column
 * and pick the lowest id when several users share a key (#81). The legacy
 * fallback in computeLeaderboard() and backfillMatchPlayers() in lib/stats.ts
 * group free-text names with the same key (#72), also lowest id first.
 */
export function legacyNameKey(name: string): string {
  return normalizeUsername(name).toLowerCase();
}

export function guestEmailFor(username: string): string {
  const slug =
    username
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'player';
  return `guest+${slug}@players.local`;
}

export async function findUserByUsername(
  db: Client,
  username: string
): Promise<PlayerRef | null> {
  const name = normalizeUsername(username);
  if (!name) return null;

  const { rows } = await db.execute({
    sql: `SELECT id, username, COALESCE(is_guest, 0) as is_guest
          FROM users WHERE username_key = ? ORDER BY id LIMIT 1`,
    args: [legacyNameKey(name)],
  });

  if (rows.length === 0) return null;
  return {
    id: Number(rows[0].id),
    username: String(rows[0].username),
    is_guest: Number(rows[0].is_guest),
  };
}

export async function findUserById(
  db: Client,
  userId: number
): Promise<PlayerRef | null> {
  const { rows } = await db.execute({
    sql: `SELECT id, username, COALESCE(is_guest, 0) as is_guest FROM users WHERE id = ?`,
    args: [userId],
  });
  if (rows.length === 0) return null;
  return {
    id: Number(rows[0].id),
    username: String(rows[0].username),
    is_guest: Number(rows[0].is_guest),
  };
}

/**
 * Characters that render as nothing: Unicode default-ignorable code points
 * (zero width space U+200B, ZWNJ/ZWJ U+200C/U+200D, word joiner U+2060, BOM
 * U+FEFF, soft hyphen, variation selectors, Hangul fillers, ...) and format
 * characters (general category Cf), except the prepended concatenation marks
 * (U+0600-U+0605, U+06DD, U+070F, U+0890-U+0891, U+08E2, U+110BD, U+110CD),
 * which are Cf but render (#108). JavaScript's \s matches none of them, so
 * normalizeUsername() keeps them.
 *
 * ECMAScript has no \p{Prepended_Concatenation_Mark}, and the `v` flag's set
 * subtraction needs an ES2024 target, so the marks are listed explicitly.
 */
const INVISIBLE_CHARS =
  /(?![\u0600-\u0605\u06DD\u070F\u0890\u0891\u08E2\u{110BD}\u{110CD}])[\p{Default_Ignorable_Code_Point}\p{Cf}]/gu;

/**
 * Characters that take a character cell but show nothing; they do not count
 * towards the minimum length: U+2800 BRAILLE PATTERN BLANK (#108).
 */
const BLANK_OR_INVISIBLE_CHARS = new RegExp(`${INVISIBLE_CHARS.source}|\\u2800`, 'gu');

/**
 * A ceiling on the stored name in UTF-16 code units. The limits count
 * visible graphemes, and a grapheme can carry any number of combining marks
 * or invisible characters, so without it a name had no real length cap.
 * 400 leaves room for 40 of the longest common graphemes (emoji ZWJ
 * sequences of up to about 10 code units).
 */
const MAX_NAME_CODE_UNITS = 400;

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function graphemeList(text: string): string[] {
  return Array.from(graphemes.segment(text), (s) => s.segment);
}

/** The number of user-perceived characters (grapheme clusters) in `text`. */
export function graphemeCount(text: string): number {
  return graphemeList(text).length;
}

/**
 * The number of visible user-perceived characters in a name: grapheme
 * clusters made only of characters matching `hidden` are dropped, then
 * whitespace is trimmed and collapsed again. A cluster that has a visible
 * character keeps its invisible parts, so an emoji ZWJ sequence or an emoji
 * with a variation selector still counts as one character.
 */
function visibleGraphemeCount(name: string, hidden: RegExp): number {
  const kept = graphemeList(name).filter((g) => g.replace(hidden, '') !== '');
  return graphemeCount(normalizeUsername(kept.join('')));
}

/**
 * The visible part of a normalised name: invisible characters removed, then
 * whitespace trimmed and collapsed again. Only used to measure a name; the
 * stored name and its key keep the characters (#91).
 */
export function visibleName(name: string): string {
  return normalizeUsername(name.replace(INVISIBLE_CHARS, ''));
}

/**
 * The length rule for every name a user can have, player or account: 2 to 40
 * characters after normalizeUsername(). Both limits count user-perceived
 * characters (grapheme clusters, so an emoji or a letter with combining
 * accents is one character) of the visible name (#108). The minimum also
 * ignores blank-looking characters such as U+2800, so a name made only of
 * invisible or blank characters (or with fewer than 2 visible ones) is
 * rejected instead of being stripped (#91). A name longer than 400 UTF-16
 * code units is also too long, whatever it counts as. Returns a user-facing error that
 * starts with `label`, or null when the normalised name is valid.
 */
export function nameLengthError(name: string, label: string): string | null {
  if (visibleGraphemeCount(name, BLANK_OR_INVISIBLE_CHARS) < 2) {
    return `${label} must be at least 2 characters`;
  }
  if (name.length > MAX_NAME_CODE_UNITS || visibleGraphemeCount(name, INVISIBLE_CHARS) > 40) {
    return `${label} must be at most 40 characters`;
  }
  return null;
}

/** Normalise a player name and check its length; throws a user-facing error. */
function checkedPlayerName(username: string): string {
  const name = normalizeUsername(username);
  const error = nameLengthError(name, 'Player name');
  if (error) throw new Error(error);
  return name;
}

/** Find an existing user by name key (lowest id first), or create a guest player. */
export async function findOrCreatePlayer(
  db: Client,
  username: string
): Promise<PlayerRef & { created: boolean }> {
  const name = checkedPlayerName(username);

  const existing = await findUserByUsername(db, name);
  if (existing) {
    return { ...existing, created: false };
  }

  const hashed = await bcrypt.hash(randomUUID(), 10);
  const email = guestEmailFor(name);

  try {
    const result = await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, 1)`,
      args: [name, legacyNameKey(name), email, hashed],
    });
    return {
      id: Number(result.lastInsertRowid),
      username: name,
      is_guest: 1,
      created: true,
    };
  } catch {
    // Race or email collision — retry lookup
    const again = await findUserByUsername(db, name);
    if (again) return { ...again, created: false };

    const byEmail = await db.execute({
      sql: `SELECT id, username, COALESCE(is_guest, 0) as is_guest FROM users WHERE email = ?`,
      args: [email],
    });
    if (byEmail.rows.length > 0) {
      return {
        id: Number(byEmail.rows[0].id),
        username: String(byEmail.rows[0].username),
        is_guest: Number(byEmail.rows[0].is_guest),
        created: false,
      };
    }
    throw new Error(`Could not create player "${name}"`);
  }
}

/** A guest player that does not exist yet and still has to be created. */
export type NewGuest = { username: string; email: string };

/** Result of looking up a player slot without writing anything. */
export type PlayerLookup = { player: PlayerRef } | { guest: NewGuest };

async function lookupPlayerByName(db: Client, username: string): Promise<PlayerLookup> {
  const name = checkedPlayerName(username);

  const existing = await findUserByUsername(db, name);
  if (existing) return { player: existing };

  // Same fallback as findOrCreatePlayer(): a guest email that is already
  // taken resolves to the user who owns it.
  const email = guestEmailFor(name);
  const { rows } = await db.execute({
    sql: `SELECT id, username, COALESCE(is_guest, 0) as is_guest FROM users WHERE email = ?`,
    args: [email],
  });
  if (rows.length > 0) {
    return {
      player: {
        id: Number(rows[0].id),
        username: String(rows[0].username),
        is_guest: Number(rows[0].is_guest),
      },
    };
  }

  return { guest: { username: name, email } };
}

/**
 * Resolve a player slot without creating a guest. A valid `userId` wins;
 * otherwise the name is matched by its key (lowest id first), then by guest email. An
 * unknown name comes back as a `guest` to create later with
 * `insertGuestStatement()`, for example inside the same write batch that uses it.
 */
export async function lookupPlayer(
  db: Client,
  input: PlayerInput | string | null | undefined
): Promise<PlayerLookup> {
  if (input == null) {
    throw new Error('Player is required');
  }

  if (typeof input === 'string') {
    return lookupPlayerByName(db, input);
  }

  if (typeof input.userId === 'number' && Number.isFinite(input.userId)) {
    const byId = await findUserById(db, input.userId);
    if (byId) return { player: byId };
  }

  if (input.username) {
    return lookupPlayerByName(db, input.username);
  }

  throw new Error('Player must include userId or username');
}

/**
 * Statement that creates the guest unless a user with the same name or guest
 * email exists by then (another request may have created it meanwhile), so it
 * never fails on the UNIQUE constraints.
 */
export async function insertGuestStatement(guest: NewGuest): Promise<InStatement> {
  const hashed = await bcrypt.hash(randomUUID(), 10);
  const key = legacyNameKey(guest.username);
  return {
    sql: `INSERT INTO users (username, username_key, email, password, is_guest)
          SELECT ?, ?, ?, ?, 1
          WHERE NOT EXISTS (
            SELECT 1 FROM users WHERE username_key = ? OR email = ?
          )`,
    args: [guest.username, key, guest.email, hashed, key, guest.email],
  };
}

/**
 * SQL expression (with its args) for the id of a guest's user row, found the
 * same way as `lookupPlayer()`: by name first, then by guest email.
 */
export function guestIdExpression(guest: NewGuest): { sql: string; args: string[] } {
  return {
    sql: `COALESCE(
            (SELECT id FROM users WHERE username_key = ? ORDER BY id LIMIT 1),
            (SELECT id FROM users WHERE email = ?)
          )`,
    args: [legacyNameKey(guest.username), guest.email],
  };
}

export type PlayerInput =
  | { userId: number; username?: string }
  | { username: string; userId?: number };

/** Escape LIKE wildcards so the term matches literally (use with ESCAPE '\'). */
function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export async function searchUsers(
  db: Client,
  query: string,
  limit = 20
): Promise<PlayerRef[]> {
  const q = normalizeUsername(query);
  const capped = Math.min(Math.max(limit, 1), 50);

  if (!q) {
    const { rows } = await db.execute({
      sql: `SELECT id, username, COALESCE(is_guest, 0) as is_guest
            FROM users ORDER BY username COLLATE NOCASE ASC LIMIT ?`,
      args: [capped],
    });
    return rows.map((r) => ({
      id: Number(r.id),
      username: String(r.username),
      is_guest: Number(r.is_guest),
    }));
  }

  const escaped = escapeLike(q);
  const { rows } = await db.execute({
    sql: `SELECT id, username, COALESCE(is_guest, 0) as is_guest
          FROM users
          WHERE username LIKE ? ESCAPE '\\' COLLATE NOCASE OR username_key = ?
          ORDER BY
            CASE WHEN username_key = ? THEN 0
                 WHEN LOWER(username) LIKE LOWER(?) ESCAPE '\\' THEN 1
                 ELSE 2 END,
            username COLLATE NOCASE ASC
          LIMIT ?`,
    args: [`%${escaped}%`, legacyNameKey(q), legacyNameKey(q), `${escaped}%`, capped],
  });

  return rows.map((r) => ({
    id: Number(r.id),
    username: String(r.username),
    is_guest: Number(r.is_guest),
  }));
}
