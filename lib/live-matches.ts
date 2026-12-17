import type { Client, InStatement, InValue, Row } from '@libsql/client';

// Live matches (#188): the score of a match being played right now on a
// scorer's linked watch, stored in `live_matches` (migration 8). The scorer's
// watch starts, updates and ends it (#189); the other players' watches list
// and read it (#190). Team 1 is the scorer and the partner, team 2 the two
// opponents. A row is stale once it has not been updated for longer than
// LIVE_MATCH_STALE_MS: stale rows are never listed or read, and
// deleteStaleLiveMatches() removes them.

/** A live match not updated for longer than this (30 minutes) is stale. */
export const LIVE_MATCH_STALE_MS = 30 * 60 * 1000;
/** Longest match key; the same key is later the match's idempotency key. */
export const MAX_LIVE_MATCH_KEY_LENGTH = 64;
/** Default number of live matches listed for a player (#190). */
export const LIVE_MATCH_LIST_LIMIT = 3;

/** A non-scorer slot: a user id, or a guest stored only by name. */
export type LivePlayer = { userId: number } | { guestName: string };

/** The three players other than the scorer. */
export interface LiveMatchPlayers {
  partner: LivePlayer;
  opponent1: LivePlayer;
  opponent2: LivePlayer;
}

export interface UpsertLiveMatchInput {
  scorerId: number;
  /** The watch's match key, 1 to MAX_LIVE_MATCH_KEY_LENGTH characters. */
  clientKey: string;
  players: LiveMatchPlayers;
  /** The score; stored as JSON text. The caller validates its fields. */
  state: unknown;
}

/** One entry of listLiveMatchesForPlayer(). */
export interface LiveMatchListItem {
  id: number;
  scorerId: number;
  /** The scorer's full username (shorten it for the watch). */
  scorerName: string;
  /** Milliseconds since the epoch. */
  updatedAt: number;
}

/** A slot of a live match as read back: user id (null for a guest) and name. */
export interface LiveMatchSlot {
  userId: number | null;
  /** The user's username, or the guest's stored name. */
  name: string;
}

/** One live match as seen by one of its players (getLiveMatchForPlayer()). */
export interface LiveMatchView {
  id: number;
  /** The reading player's team: 1 = scorer and partner, 2 = opponents. */
  myTeam: 1 | 2;
  scorer: LiveMatchSlot;
  partner: LiveMatchSlot;
  opponent1: LiveMatchSlot;
  opponent2: LiveMatchSlot;
  /** The four full names by team: [[scorer, partner], [opponent1, opponent2]]. */
  names: [[string, string], [string, string]];
  /** The stored state, parsed from JSON. */
  state: unknown;
  /** Milliseconds since the epoch. */
  createdAt: number;
  updatedAt: number;
}

const SLOTS = ['partner', 'opponent1', 'opponent2'] as const;

/** The (id, name) column values of a slot; exactly one is non-null. */
function slotColumns(player: LivePlayer): [number | null, string | null] {
  if ('userId' in player) {
    if (!Number.isSafeInteger(player.userId) || player.userId <= 0) {
      throw new TypeError('A live match player id must be a positive integer');
    }
    return [player.userId, null];
  }
  if (typeof player.guestName !== 'string' || !player.guestName) {
    throw new TypeError('A live match guest name must be a non-empty string');
  }
  return [null, player.guestName];
}

/** Rows updated at or after this time are fresh. */
function freshSince(now: number): number {
  return now - LIVE_MATCH_STALE_MS;
}

/** Validated column values of an upsert, in INSERT column order. */
function upsertArgs(input: UpsertLiveMatchInput, now: number): InValue[] {
  const { scorerId, clientKey, players, state } = input;
  if (typeof clientKey !== 'string' || !clientKey || clientKey.length > MAX_LIVE_MATCH_KEY_LENGTH) {
    throw new RangeError(`A live match key must be 1 to ${MAX_LIVE_MATCH_KEY_LENGTH} characters`);
  }
  const slotArgs = SLOTS.flatMap((slot) => slotColumns(players[slot]));
  return [scorerId, clientKey, ...slotArgs, JSON.stringify(state ?? null), now, now];
}

const UPSERT_COLUMNS = `INSERT INTO live_matches (scorer_id, client_key, partner_id, partner_name,
            opponent1_id, opponent1_name, opponent2_id, opponent2_name, state, created_at, updated_at)`;

const UPSERT_CONFLICT = `ON CONFLICT (scorer_id, client_key) DO UPDATE SET
            partner_id = excluded.partner_id, partner_name = excluded.partner_name,
            opponent1_id = excluded.opponent1_id, opponent1_name = excluded.opponent1_name,
            opponent2_id = excluded.opponent2_id, opponent2_name = excluded.opponent2_name,
            state = excluded.state, updated_at = excluded.updated_at
          RETURNING id`;

/**
 * Starts or updates the live match of `scorerId` with key `clientKey`: the
 * first call inserts a row, later calls with the same scorer and key update
 * its players, state and updated_at (created_at and id stay). Another scorer
 * with the same key gets a row of its own. Returns the live match id.
 * Throws when a slot is malformed or the key is empty or too long.
 * Writes even when a match with this key is saved; the watch endpoint uses
 * upsertLiveMatchUnlessSaved() instead.
 */
export async function upsertLiveMatch(
  db: Client,
  input: UpsertLiveMatchInput,
  now: number = Date.now()
): Promise<number> {
  const res = await db.execute({
    sql: `${UPSERT_COLUMNS}
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ${UPSERT_CONFLICT}`,
    args: upsertArgs(input, now),
  });
  return Number(res.rows[0].id);
}

/**
 * upsertLiveMatch(), but only while `scorerId` has no saved match (a
 * `matches` row it created) with idempotency key `clientKey` (#201).
 * Returns the live match id, or null when such a match exists; then nothing
 * is inserted or updated. The check and the write are one statement, so a
 * match save cannot land between them: the save's write batch inserts the
 * match and deletes the live row in one transaction, and this statement
 * either runs before it (its row is then deleted by the save) or after it
 * (it then sees the match and writes nothing). A live row can therefore
 * never outlive the save of its match. Throws like upsertLiveMatch().
 */
export async function upsertLiveMatchUnlessSaved(
  db: Client,
  input: UpsertLiveMatchInput,
  now: number = Date.now()
): Promise<number | null> {
  // The WHERE clause also keeps SQLite from reading ON CONFLICT as part of
  // a join in INSERT ... SELECT (see the SQLite upsert documentation).
  const res = await db.execute({
    sql: `${UPSERT_COLUMNS}
          SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
          WHERE NOT EXISTS (SELECT 1 FROM matches WHERE created_by = ? AND client_id = ?)
          ${UPSERT_CONFLICT}`,
    args: [...upsertArgs(input, now), input.scorerId, input.clientKey],
  });
  const row = res.rows[0];
  return row ? Number(row.id) : null;
}

/**
 * The statement that deletes the live match of `scorerId` with key
 * `clientKey`, for use inside a write batch (for example when a match with
 * that idempotency key is saved, #189).
 */
export function deleteLiveMatchStatement(scorerId: number, clientKey: string): InStatement {
  return {
    sql: `DELETE FROM live_matches WHERE scorer_id = ? AND client_key = ?`,
    args: [scorerId, clientKey],
  };
}

/**
 * Deletes the live match of `scorerId` with key `clientKey`. Returns whether
 * a row was deleted; deleting a missing match is not an error.
 */
export async function deleteLiveMatch(db: Client, scorerId: number, clientKey: string): Promise<boolean> {
  const res = await db.execute(deleteLiveMatchStatement(scorerId, clientKey));
  return res.rowsAffected > 0;
}

/**
 * The fresh live matches in which `userId` is the partner or an opponent,
 * newest update first (ties by id, newest first), at most `limit`. Never
 * the user's own matches as scorer; a guest slot never matches a user.
 */
export async function listLiveMatchesForPlayer(
  db: Client,
  userId: number,
  now: number = Date.now(),
  limit: number = LIVE_MATCH_LIST_LIMIT
): Promise<LiveMatchListItem[]> {
  const { rows } = await db.execute({
    sql: `SELECT l.id, l.scorer_id, l.updated_at, COALESCE(u.username, '') AS scorer_name
          FROM live_matches l LEFT JOIN users u ON u.id = l.scorer_id
          WHERE (l.partner_id = ? OR l.opponent1_id = ? OR l.opponent2_id = ?)
            AND l.scorer_id <> ? AND l.updated_at >= ?
          ORDER BY l.updated_at DESC, l.id DESC
          LIMIT ?`,
    args: [userId, userId, userId, userId, freshSince(now), limit],
  });
  return rows.map((r) => ({
    id: Number(r.id),
    scorerId: Number(r.scorer_id),
    scorerName: String(r.scorer_name),
    updatedAt: Number(r.updated_at),
  }));
}

function readSlot(row: Row, slot: 'scorer' | (typeof SLOTS)[number]): LiveMatchSlot {
  const id = row[`${slot}_id`];
  return {
    userId: id === null ? null : Number(id),
    // Never null: the query falls back to '' for a missing scorer, and a
    // slot holds a user id with a username or a guest name.
    name: String(row[`${slot}_name`]),
  };
}

/**
 * Live match `id` as seen by `userId`, or null when it does not exist, is
 * stale, or `userId` is not its partner or an opponent (the same answer for
 * all, so ids cannot be probed). The scorer reading their own match also
 * gets null, as does any guest slot. Usernames come from `users`; guests
 * keep their stored name.
 */
export async function getLiveMatchForPlayer(
  db: Client,
  id: number,
  userId: number,
  now: number = Date.now()
): Promise<LiveMatchView | null> {
  const { rows } = await db.execute({
    sql: `SELECT l.id, l.scorer_id, l.partner_id, l.opponent1_id, l.opponent2_id,
            l.state, l.created_at, l.updated_at,
            COALESCE(s.username, '') AS scorer_name,
            COALESCE(p.username, l.partner_name) AS partner_name,
            COALESCE(o1.username, l.opponent1_name) AS opponent1_name,
            COALESCE(o2.username, l.opponent2_name) AS opponent2_name
          FROM live_matches l
          LEFT JOIN users s ON s.id = l.scorer_id
          LEFT JOIN users p ON p.id = l.partner_id
          LEFT JOIN users o1 ON o1.id = l.opponent1_id
          LEFT JOIN users o2 ON o2.id = l.opponent2_id
          WHERE l.id = ? AND l.updated_at >= ? AND l.scorer_id <> ?
            AND (l.partner_id = ? OR l.opponent1_id = ? OR l.opponent2_id = ?)`,
    args: [id, freshSince(now), userId, userId, userId, userId],
  });
  const row = rows[0];
  if (!row) return null;

  const scorer = readSlot(row, 'scorer');
  const partner = readSlot(row, 'partner');
  const opponent1 = readSlot(row, 'opponent1');
  const opponent2 = readSlot(row, 'opponent2');
  return {
    id: Number(row.id),
    myTeam: partner.userId === userId ? 1 : 2,
    scorer,
    partner,
    opponent1,
    opponent2,
    names: [
      [scorer.name, partner.name],
      [opponent1.name, opponent2.name],
    ],
    state: JSON.parse(String(row.state)),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

/**
 * Deletes every live match not updated for longer than LIVE_MATCH_STALE_MS
 * before `now`. Returns the number of rows deleted. Uses the updated_at
 * index, so it is cheap to call on every request.
 */
export async function deleteStaleLiveMatches(db: Client, now: number = Date.now()): Promise<number> {
  const res = await db.execute({
    sql: `DELETE FROM live_matches WHERE updated_at < ?`,
    args: [freshSince(now)],
  });
  return res.rowsAffected;
}
