import { randomUUID } from 'crypto';
import bcrypt from 'bcryptjs';
import type { Client, InStatement, InValue, Row } from '@libsql/client';
import { guestSlug, legacyGuestSlug } from './guest-slug';
import { legacyNameKey, nameLengthError, normalizeUsername } from './name-length';

// The pure name rules live in lib/name-length.ts so Client Components can use
// them too (#120); they are re-exported here for existing server imports.
export {
  graphemeCount,
  legacyNameKey,
  nameLengthError,
  normalizeUsername,
  visibleName,
} from './name-length';

export type PlayerRef = {
  id: number;
  username: string;
  is_guest?: number | boolean;
};

/**
 * The synthetic email of a guest player. Guests created by an account
 * (`ownerId`, #155) get `guest+<ownerId>+<slug>@players.local`, so each
 * account's "Guest 1" is its own row; guests without an owner (created by the
 * legacy match backfill, or before #155) keep `guest+<slug>@players.local`.
 * The slug is built by guestSlug() in lib/guest-slug.ts: only Latin letters,
 * digits and hyphens, with accents removed and Greek and Cyrillic letters
 * transliterated (#182), so "Ann Lee" and "Ann-Lee" are one guest of the same
 * owner (#62) while "Νίκος" and "Γιώργος" are two. A slug never contains `+`,
 * so the two forms never clash.
 *
 * Guests created before #182 keep the email of the old rule (the lower-cased
 * name with every run of characters other than a-z and 0-9 turned into one
 * hyphen, `player` when nothing was left). It equals the new email for
 * names written only in ASCII; lookupGuest() also finds the other old
 * guests by the old email, but only for a name with the same new slug.
 */
export function guestEmailFor(username: string, ownerId: number | null = null): string {
  return emailWithSlug(guestSlug(username), ownerId);
}

function emailWithSlug(slug: string, ownerId: number | null): string {
  const local = ownerId == null ? `guest+${slug}` : `guest+${ownerId}+${slug}`;
  return `${local}@${GUEST_EMAIL_DOMAIN}`;
}

/** The email domain of every guest player; reserved, so no account can use it. */
export const GUEST_EMAIL_DOMAIN = 'players.local';

/**
 * True for an address on the guest domain, ignoring case and surrounding
 * spaces. Registration refuses these (#179): an account holding a guest's
 * address would make creating that guest fail.
 */
export function isGuestEmail(email: string): boolean {
  return email.trim().toLowerCase().endsWith(`@${GUEST_EMAIL_DOMAIN}`);
}

const PLAYER_COLUMNS = `id, username, COALESCE(is_guest, 0) as is_guest`;

/**
 * SQL condition, with the guest email as its one argument, for a guest row
 * with that address. Registered accounts never match, even one that holds a
 * guest-domain address from before registration refused them (#179).
 */
const GUEST_EMAIL_MATCH = `email = ? AND COALESCE(is_guest, 0) = 1`;

function toPlayerRef(row: Row): PlayerRef {
  return {
    id: Number(row.id),
    username: String(row.username),
    is_guest: Number(row.is_guest),
  };
}

/**
 * The user without a guest owner (a registered account or a guest from
 * before #155) whose name key matches, lowest id first. Guests that belong
 * to an account are never found by this global lookup.
 */
export async function findUserByUsername(
  db: Client,
  username: string
): Promise<PlayerRef | null> {
  const name = normalizeUsername(username);
  if (!name) return null;

  const { rows } = await db.execute({
    sql: `SELECT ${PLAYER_COLUMNS}
          FROM users WHERE username_key = ? AND guest_owner_id IS NULL ORDER BY id LIMIT 1`,
    args: [legacyNameKey(name)],
  });

  return rows.length === 0 ? null : toPlayerRef(rows[0]);
}

export async function findUserById(
  db: Client,
  userId: number
): Promise<PlayerRef | null> {
  const { rows } = await db.execute({
    sql: `SELECT ${PLAYER_COLUMNS} FROM users WHERE id = ?`,
    args: [userId],
  });
  return rows.length === 0 ? null : toPlayerRef(rows[0]);
}

/**
 * SQL condition, with `viewerId` as its one argument, for the users an
 * account may pick as players: everyone except the guests of other accounts.
 */
const VISIBLE_TO = `(guest_owner_id IS NULL OR guest_owner_id = ?)`;

/** The user with this id, unless it is a guest of another account than `viewerId`. */
async function findVisibleUserById(
  db: Client,
  userId: number,
  viewerId: number
): Promise<PlayerRef | null> {
  const { rows } = await db.execute({
    sql: `SELECT ${PLAYER_COLUMNS} FROM users WHERE id = ? AND ${VISIBLE_TO}`,
    args: [userId, viewerId],
  });
  return rows.length === 0 ? null : toPlayerRef(rows[0]);
}

/** The registered account (not a guest) with this name key, lowest id first. */
async function findAccountByName(db: Client, name: string): Promise<PlayerRef | null> {
  const { rows } = await db.execute({
    sql: `SELECT ${PLAYER_COLUMNS}
          FROM users
          WHERE username_key = ? AND COALESCE(is_guest, 0) = 0 AND guest_owner_id IS NULL
          ORDER BY id LIMIT 1`,
    args: [legacyNameKey(name)],
  });
  return rows.length === 0 ? null : toPlayerRef(rows[0]);
}

/** Normalise a player name and check its length; throws a user-facing error. */
function checkedPlayerName(username: string): string {
  const name = normalizeUsername(username);
  const error = nameLengthError(name, 'Player name');
  if (error) throw new Error(error);
  return name;
}

/** A guest player that does not exist yet and still has to be created. */
export type NewGuest = {
  username: string;
  email: string;
  /** The account the guest belongs to; null only for the legacy backfill. */
  ownerId: number | null;
};

/** Result of looking up a player slot without writing anything. */
export type PlayerLookup = { player: PlayerRef } | { guest: NewGuest };

/**
 * The guest called `name` among the guests of `ownerId` (null: the guests
 * without an owner and, as before #155, any other user without one), found
 * by name key first, then by guest email, so "Ann Lee" and "Ann-Lee" are one
 * guest (an old guest from before #182 also by its old email, see above). Only guest rows match by guest email, so a registered account that
 * holds a guest address is never returned as a guest. Unknown names come
 * back as a guest to create.
 *
 * Throws a user-facing error when the guest to create cannot get its address
 * because another row already holds it (#179): an account registered with a
 * guest-domain address before registration refused them. Creating the guest
 * would otherwise fail on the unique email index with a server error.
 */
async function lookupGuest(db: Client, name: string, ownerId: number | null): Promise<PlayerLookup> {
  const email = guestEmailFor(name, ownerId);
  const oldEmail = emailWithSlug(legacyGuestSlug(name), ownerId);
  const key = legacyNameKey(name);
  const { rows } = await db.execute({
    sql: `SELECT ${PLAYER_COLUMNS}, username_key
          FROM users
          WHERE guest_owner_id IS ?
            AND (username_key = ? OR (email IN (?, ?) AND COALESCE(is_guest, 0) = 1))
          ORDER BY CASE WHEN username_key = ? THEN 0 ELSE 1 END, id
          LIMIT 3`,
    args: [ownerId, key, email, oldEmail, key],
  });
  // By name key first (lowest id); otherwise a guest whose name builds the
  // same email today. Guests from before #182 keep the email of the old slug
  // rule (every Greek name was `player`, "Émile" was `mile`), so they are only
  // found by that email for a name with the same new slug: "Νίκος!" finds an
  // old "Νίκος", but "Γιώργος", "Player" or "Mile" never does (#182).
  const match =
    rows.find((row) => row.username_key === key) ??
    rows.find((row) => guestEmailFor(String(row.username), ownerId) === email);
  if (match) return { player: toPlayerRef(match) };

  const taken = await db.execute({ sql: `SELECT 1 FROM users WHERE email = ? LIMIT 1`, args: [email] });
  if (taken.rows.length > 0) {
    throw new Error(`The guest name "${name}" is not available; choose another name`);
  }
  return { guest: { username: name, email, ownerId } };
}

/**
 * Resolve a player slot of a match recorded (or edited) by `ownerId`,
 * without creating a guest:
 *
 * - `{ userId }`: that user, unless it is a guest of another account; an
 *   unknown or hidden id falls back to `username` when one is given.
 * - `{ username }` (the web form and other clients typing a name): the
 *   registered account with that name, else the caller's own guest.
 * - a plain string (the watch's "Guest 1" to "Guest 3"): always a guest
 *   name, so only the caller's own guests; it never resolves to a registered
 *   account or to another account's guest (#155).
 *
 * Names match by their key (lowest id first), guests also by guest email. An
 * unknown name comes back as a `guest` of `ownerId` to create later with
 * `insertGuestStatement()`, for example inside the same write batch that uses it.
 */
export async function lookupPlayer(
  db: Client,
  input: PlayerInput | string | null | undefined,
  ownerId: number
): Promise<PlayerLookup> {
  if (input == null) {
    throw new Error('Player is required');
  }

  if (typeof input === 'string') {
    return lookupGuest(db, checkedPlayerName(input), ownerId);
  }

  if (typeof input.userId === 'number' && Number.isFinite(input.userId)) {
    const byId = await findVisibleUserById(db, input.userId, ownerId);
    if (byId) return { player: byId };
  }

  if (input.username) {
    const name = checkedPlayerName(input.username);
    const account = await findAccountByName(db, name);
    if (account) return { player: account };
    return lookupGuest(db, name, ownerId);
  }

  throw new Error('Player must include userId or username');
}

/**
 * Resolve a free-text name of a legacy match for the backfill, the way names
 * resolved before #155: any user without a guest owner by name key (lowest id
 * first), then by unowned guest email; an unknown name comes back as a guest
 * without an owner. Guests that belong to an account are never matched.
 */
export async function lookupLegacyName(db: Client, username: string): Promise<PlayerLookup> {
  const name = checkedPlayerName(username);
  const existing = await findUserByUsername(db, name);
  if (existing) return { player: existing };
  return lookupGuest(db, name, null);
}

/**
 * Statement that creates the guest unless its owner has a guest with the
 * same name key or guest email by then (another request may have created it
 * meanwhile), so it never fails on the unique email or username index.
 */
export async function insertGuestStatement(guest: NewGuest): Promise<InStatement> {
  const hashed = await bcrypt.hash(randomUUID(), 10);
  const key = legacyNameKey(guest.username);
  return {
    sql: `INSERT INTO users (username, username_key, email, password, is_guest, guest_owner_id)
          SELECT ?, ?, ?, ?, 1, ?
          WHERE NOT EXISTS (
            SELECT 1 FROM users WHERE guest_owner_id IS ? AND (username_key = ? OR email = ?)
          )`,
    args: [guest.username, key, guest.email, hashed, guest.ownerId, guest.ownerId, key, guest.email],
  };
}

/**
 * SQL expression (with its args) for the id of a guest's user row, found the
 * same way as `lookupPlayer()`: among its owner's rows, by name first, then
 * by guest email (guest rows only).
 */
export function guestIdExpression(guest: NewGuest): { sql: string; args: InValue[] } {
  return {
    sql: `COALESCE(
            (SELECT id FROM users WHERE guest_owner_id IS ? AND username_key = ? ORDER BY id LIMIT 1),
            (SELECT id FROM users WHERE guest_owner_id IS ? AND ${GUEST_EMAIL_MATCH})
          )`,
    args: [guest.ownerId, legacyNameKey(guest.username), guest.ownerId, guest.email],
  };
}

/**
 * Find a player by name for `ownerId` the way a `{ username }` slot resolves
 * (a registered account, else the caller's own guest), or create the
 * caller's guest. The insert and the read-back run in one write batch, so a
 * concurrent request creating the same guest yields the same row.
 */
export async function findOrCreatePlayer(
  db: Client,
  username: string,
  ownerId: number
): Promise<PlayerRef & { created: boolean }> {
  const found = await lookupPlayer(db, { username }, ownerId);
  if ('player' in found) return { ...found.player, created: false };

  const { guest } = found;
  const id = guestIdExpression(guest);
  const [inserted, selected] = await db.batch(
    [
      await insertGuestStatement(guest),
      { sql: `SELECT ${PLAYER_COLUMNS} FROM users WHERE id = ${id.sql}`, args: id.args },
    ],
    'write'
  );
  if (selected.rows.length === 0) {
    throw new Error(`Could not create player "${guest.username}"`);
  }
  return { ...toPlayerRef(selected.rows[0]), created: inserted.rowsAffected > 0 };
}

export type PlayerInput =
  | { userId: number; username?: string }
  | { username: string; userId?: number };

/** Escape LIKE wildcards so the term matches literally (use with ESCAPE '\'). */
function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * Players whose name contains `query` (all players when it is blank), as
 * `viewerId` may pick them: guests of other accounts are left out (#155).
 */
export async function searchUsers(
  db: Client,
  query: string,
  limit: number,
  viewerId: number
): Promise<PlayerRef[]> {
  const q = normalizeUsername(query);
  const capped = Math.min(Math.max(limit, 1), 50);

  if (!q) {
    const { rows } = await db.execute({
      sql: `SELECT id, username, COALESCE(is_guest, 0) as is_guest
            FROM users WHERE ${VISIBLE_TO}
            ORDER BY username COLLATE NOCASE ASC LIMIT ?`,
      args: [viewerId, capped],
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
          WHERE (username LIKE ? ESCAPE '\\' COLLATE NOCASE OR username_key = ?) AND ${VISIBLE_TO}
          ORDER BY
            CASE WHEN username_key = ? THEN 0
                 WHEN LOWER(username) LIKE LOWER(?) ESCAPE '\\' THEN 1
                 ELSE 2 END,
            username COLLATE NOCASE ASC
          LIMIT ?`,
    args: [`%${escaped}%`, legacyNameKey(q), viewerId, legacyNameKey(q), `${escaped}%`, capped],
  });

  return rows.map((r) => ({
    id: Number(r.id),
    username: String(r.username),
    is_guest: Number(r.is_guest),
  }));
}
