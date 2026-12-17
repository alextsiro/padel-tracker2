import type { Client, InStatement, InValue, Row } from '@libsql/client';
import { deleteLiveMatch, deleteLiveMatchStatement } from './live-matches';
import {
  guestIdExpression,
  insertGuestStatement,
  lookupPlayer,
  type NewGuest,
  type PlayerInput,
  type PlayerLookup,
} from './players';

export type PlayerSlot = PlayerInput | string;

export type MatchInput = {
  team1_player1: PlayerSlot;
  team1_player2: PlayerSlot;
  team2_player1: PlayerSlot;
  team2_player2: PlayerSlot;
  team1Sets: number;
  team2Sets: number;
};

export type MatchValidation =
  | { ok: true; input: MatchInput }
  | { ok: false; error: string };

export type RecordedMatch = {
  matchId: number;
  players: { id: number; username: string }[];
};

/** A problem with the submitted match that the client can fix (HTTP 400). */
export class MatchInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MatchInputError';
  }
}

export const MAX_SETS = 20;

/**
 * Check the shape of a match request body. Players are only checked for
 * presence here; `recordMatch()` resolves them and checks they are distinct.
 */
export function validateMatchInput(body: unknown): MatchValidation {
  const b = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;

  if (
    b.team1_player1 == null ||
    b.team1_player2 == null ||
    b.team2_player1 == null ||
    b.team2_player2 == null
  ) {
    return { ok: false, error: 'All four players are required' };
  }

  if (b.team1_sets === undefined || b.team2_sets === undefined) {
    return { ok: false, error: 'Sets are required' };
  }

  const t1 = Number(b.team1_sets);
  const t2 = Number(b.team2_sets);

  if (!Number.isFinite(t1) || !Number.isFinite(t2)) {
    return { ok: false, error: 'Sets must be valid numbers' };
  }

  if (t1 < 0 || t2 < 0 || !Number.isInteger(t1) || !Number.isInteger(t2)) {
    return { ok: false, error: 'Sets must be non-negative integers' };
  }

  if (t1 > MAX_SETS || t2 > MAX_SETS) {
    return { ok: false, error: `Sets must be at most ${MAX_SETS}` };
  }

  return {
    ok: true,
    input: {
      team1_player1: b.team1_player1 as PlayerSlot,
      team1_player2: b.team1_player2 as PlayerSlot,
      team2_player1: b.team2_player1 as PlayerSlot,
      team2_player2: b.team2_player2 as PlayerSlot,
      team1Sets: t1,
      team2Sets: t2,
    },
  };
}

type SqlValue = { sql: string; args: InValue[] };

/** The four slots of a match, resolved to SQL ready for one write batch. */
type ResolvedSlots = {
  /** Statements creating the new guests; they run first in the batch. */
  guestInserts: InStatement[];
  /** Each slot's user id: a known id, or a lookup of a guest created earlier in the batch. */
  ids: SqlValue[];
  /** Each slot's username, the same way. */
  names: SqlValue[];
};

const SLOT_POSITIONS = [
  { team: 1, position: 1 },
  { team: 1, position: 2 },
  { team: 2, position: 1 },
  { team: 2, position: 2 },
];

/**
 * Look up the four players without writing anything, check they are four
 * different people, and build the guest inserts and per-slot SQL values that
 * recordMatch() and updateMatch() put in their write batch. Names resolve
 * for `ownerId`, the user recording the match, and new guests belong to that
 * user (#155). Throws `MatchInputError` for bad players.
 */
async function resolveSlots(db: Client, input: MatchInput, ownerId: number): Promise<ResolvedSlots> {
  let slots: PlayerLookup[];
  try {
    slots = await Promise.all([
      lookupPlayer(db, input.team1_player1, ownerId),
      lookupPlayer(db, input.team1_player2, ownerId),
      lookupPlayer(db, input.team2_player1, ownerId),
      lookupPlayer(db, input.team2_player2, ownerId),
    ]);
  } catch (err) {
    throw new MatchInputError(err instanceof Error ? err.message : 'Invalid player');
  }

  // New guests are compared by guest email, which is derived from the
  // normalised, lower-cased name, so `Zed` and ` zed ` are the same person.
  const keys = slots.map((s) => ('player' in s ? `id:${s.player.id}` : `guest:${s.guest.email}`));
  if (new Set(keys).size !== 4) {
    throw new MatchInputError('All four players must be different people');
  }

  const guests = slots.flatMap((s): NewGuest[] => ('guest' in s ? [s.guest] : []));
  const guestInserts = await Promise.all(guests.map(insertGuestStatement));

  // Each slot as an SQL value: a known user id, or a lookup of the guest
  // created earlier in the same batch.
  const ids = slots.map((s): SqlValue =>
    'player' in s ? { sql: '?', args: [s.player.id] } : guestIdExpression(s.guest)
  );
  const names = slots.map((s, i): SqlValue =>
    'player' in s
      ? { sql: '?', args: [s.player.username] }
      : { sql: `(SELECT username FROM users WHERE id = ${ids[i].sql})`, args: ids[i].args }
  );
  return { guestInserts, ids, names };
}

/**
 * Look up the four players, check they are four different people, then
 * create any new guests and write the match and its four player links in one
 * atomic write batch. Throws `MatchInputError` for bad players; any other
 * error is a database failure. Either way nothing is left behind: no match,
 * no links and no new guest. A `clientId` is stored with the match; when
 * another match of `createdBy` already has it, the unique index
 * idx_matches_client_id aborts the batch (see submitMatch()). The same
 * batch deletes the live match of `createdBy` with that key (#189).
 */
export async function recordMatch(
  db: Client,
  input: MatchInput,
  createdBy: number,
  clientId: string | null = null
): Promise<RecordedMatch> {
  const { guestInserts, ids, names } = await resolveSlots(db, input, createdBy);

  // One write batch runs as a single transaction: if any statement fails,
  // the new guests and the match row are rolled back too. It also stays on
  // the client's own connection, unlike an interactive transaction, so
  // concurrent requests on a local file database do not hit SQLITE_BUSY.
  // The links cannot use last_insert_rowid() (it changes after the first
  // link), so they take the newest match id, which the write lock keeps
  // stable within the batch. UNIQUE(match_id, user_id) on match_players
  // aborts the batch if two slots still end up as the same user.
  const statements: InStatement[] = [
    ...guestInserts,
    {
      sql: `INSERT INTO matches
            (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by, client_id)
            VALUES (${names.map((n) => n.sql).join(', ')}, ?, ?, ?, ?)`,
      args: [...names.flatMap((n) => n.args), input.team1Sets, input.team2Sets, createdBy, clientId],
    },
    ...SLOT_POSITIONS.map(({ team, position }, i) => ({
      sql: `INSERT INTO match_players (match_id, user_id, team, position)
            VALUES ((SELECT MAX(id) FROM matches), ${ids[i].sql}, ?, ?)`,
      args: [...ids[i].args, team, position],
    })),
    // A match saved under the key of the scorer's live match ends that live
    // match in the same transaction, so a saved match never stays live (#189).
    ...(clientId === null ? [] : [deleteLiveMatchStatement(createdBy, clientId)]),
    `SELECT u.id, u.username
     FROM match_players mp JOIN users u ON u.id = mp.user_id
     WHERE mp.match_id = (SELECT MAX(id) FROM matches)
     ORDER BY mp.team, mp.position`,
  ];
  const results = await db.batch(statements, 'write');

  const matchResult = results[guestInserts.length];
  const playerRows = results[results.length - 1].rows;
  return {
    matchId: Number(matchResult.lastInsertRowid),
    players: playerRows.map((r) => ({ id: Number(r.id), username: String(r.username) })),
  };
}

export const MAX_CLIENT_ID_LENGTH = 64;

export type ClientIdParse = { ok: true; clientId: string | null } | { ok: false; error: string };

/**
 * Read the optional idempotency key of a new match: the `Idempotency-Key`
 * header or the `client_id` body field. Either may be given; when both are,
 * they must be the same. A key is a string of 1 to MAX_CLIENT_ID_LENGTH
 * characters (Unicode code points), compared exactly. No key at all is
 * `clientId: null`, which records the match as before.
 */
export function parseClientId(header: string | null, body: unknown): ClientIdParse {
  const b = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const field = b.client_id;
  if (field != null && typeof field !== 'string') {
    return { ok: false, error: 'client_id must be a string' };
  }
  if (header !== null && field != null && header !== field) {
    return { ok: false, error: 'Idempotency-Key and client_id must match' };
  }
  const key = header ?? (field as string | null | undefined) ?? null;
  if (key === null) return { ok: true, clientId: null };
  const length = [...key].length;
  if (length < 1 || length > MAX_CLIENT_ID_LENGTH) {
    return { ok: false, error: `Idempotency key must be 1 to ${MAX_CLIENT_ID_LENGTH} characters` };
  }
  return { ok: true, clientId: key };
}

/**
 * The match `createdBy` recorded with idempotency key `clientId`, with its
 * players in slot order, or null when there is none.
 */
export async function findMatchByClientId(
  db: Client,
  createdBy: number,
  clientId: string
): Promise<RecordedMatch | null> {
  const { rows } = await db.execute({
    sql: `SELECT m.id AS match_id, u.id, u.username
          FROM matches m
          LEFT JOIN match_players mp ON mp.match_id = m.id
          LEFT JOIN users u ON u.id = mp.user_id
          WHERE m.created_by = ? AND m.client_id = ?
          ORDER BY mp.team, mp.position`,
    args: [createdBy, clientId],
  });
  if (rows.length === 0) return null;
  return {
    matchId: Number(rows[0].match_id),
    players: rows
      .filter((r) => r.id !== null)
      .map((r) => ({ id: Number(r.id), username: String(r.username) })),
  };
}

export type SubmittedMatch = { match: RecordedMatch; created: boolean };

/**
 * Record a new match, at most once per idempotency key and user. Without a
 * key (`clientId` null) this is recordMatch(). With one, a match that
 * `createdBy` already recorded under the same key is returned unchanged with
 * `created: false`, whatever the new input says, so a client can safely
 * retry a submission whose response it never got. Keys of different users
 * never clash.
 *
 * Two concurrent submissions with the same key can both miss the first
 * lookup; the unique index on (created_by, client_id) then aborts the second
 * write batch (rolling back its guests too), and the match the first one
 * wrote is returned instead. Errors are thrown as by recordMatch(). The
 * caller's live match with the same key, if any, is deleted (#189).
 */
export async function submitMatch(
  db: Client,
  input: MatchInput,
  createdBy: number,
  clientId: string | null
): Promise<SubmittedMatch> {
  if (clientId === null) {
    return { match: await recordMatch(db, input, createdBy), created: true };
  }
  const existing = await findMatchByClientId(db, createdBy, clientId);
  if (existing) return alreadyRecorded(db, existing, createdBy, clientId);
  try {
    return { match: await recordMatch(db, input, createdBy, clientId), created: true };
  } catch (err) {
    if (!(err instanceof MatchInputError)) {
      const winner = await findMatchByClientId(db, createdBy, clientId);
      if (winner) return alreadyRecorded(db, winner, createdBy, clientId);
    }
    throw err;
  }
}

/**
 * The answer for a retried submission. The live match with the same key is
 * deleted again, in case one was left from before #201 (a live update can
 * no longer re-create it once the match is saved). The match is saved, so a
 * failed delete is logged and the retry still gets the match (#201).
 */
async function alreadyRecorded(
  db: Client,
  match: RecordedMatch,
  createdBy: number,
  clientId: string
): Promise<SubmittedMatch> {
  try {
    await deleteLiveMatch(db, createdBy, clientId);
  } catch (err) {
    console.error('Failed to delete the live match of a saved match:', err);
  }
  return { match, created: false };
}

/**
 * Parse a match id from a URL segment. Only whole numbers of at least 1 are
 * ids; anything else (`abc`, `0`, `-3`, `1.5`, `01`) is null, which the
 * route turns into 400.
 */
export function parseMatchId(raw: string): number | null {
  if (!/^[1-9]\d*$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}

/** Who may change a match: `not_found`, `forbidden` or `ok`. */
export type MatchAccess = 'not_found' | 'forbidden' | 'ok';

/** Check that the match exists and that `userId` recorded it (created_by). */
export async function checkMatchOwner(db: Client, matchId: number, userId: number): Promise<MatchAccess> {
  const { rows } = await db.execute({
    sql: 'SELECT created_by FROM matches WHERE id = ?',
    args: [matchId],
  });
  if (rows.length === 0) return 'not_found';
  return Number(rows[0].created_by) === userId ? 'ok' : 'forbidden';
}

export type MatchChange<T> = { status: 'not_found' | 'forbidden' } | ({ status: 'ok' } & T);

/**
 * Replace the players and sets of a match recorded by `userId`, the same way
 * recordMatch() writes a new one: players are looked up first, then the new
 * guests, the match row and its four player links are written in one atomic
 * write batch. Returns `not_found` or `forbidden` without writing anything
 * when the match does not exist or another user recorded it. Throws
 * `MatchInputError` for bad players; any other error is a database failure
 * and leaves the match, its links and the guests as they were.
 */
export async function updateMatch(
  db: Client,
  matchId: number,
  input: MatchInput,
  userId: number
): Promise<MatchChange<RecordedMatch>> {
  const access = await checkMatchOwner(db, matchId, userId);
  if (access !== 'ok') return { status: access };

  const { guestInserts, ids, names } = await resolveSlots(db, input, userId);

  // The links take their match id from a lookup that also checks the owner,
  // so if the match was deleted (or changed hands) after the check above,
  // match_id is NULL, the NOT NULL constraint aborts the batch and nothing
  // is written, not even the new guests. The old links are removed before
  // the new ones go in, so UNIQUE(match_id, user_id) only fails for a real
  // duplicate.
  const ownedMatchId = { sql: '(SELECT id FROM matches WHERE id = ? AND created_by = ?)', args: [matchId, userId] };
  const statements: InStatement[] = [
    ...guestInserts,
    {
      sql: `UPDATE matches
            SET team1_player1 = ${names[0].sql}, team1_player2 = ${names[1].sql},
                team2_player1 = ${names[2].sql}, team2_player2 = ${names[3].sql},
                team1_sets = ?, team2_sets = ?
            WHERE id = ? AND created_by = ?`,
      args: [...names.flatMap((n) => n.args), input.team1Sets, input.team2Sets, matchId, userId],
    },
    { sql: 'DELETE FROM match_players WHERE match_id = ?', args: [matchId] },
    ...SLOT_POSITIONS.map(({ team, position }, i) => ({
      sql: `INSERT INTO match_players (match_id, user_id, team, position)
            VALUES (${ownedMatchId.sql}, ${ids[i].sql}, ?, ?)`,
      args: [...ownedMatchId.args, ...ids[i].args, team, position],
    })),
    {
      sql: `SELECT u.id, u.username
            FROM match_players mp JOIN users u ON u.id = mp.user_id
            WHERE mp.match_id = ?
            ORDER BY mp.team, mp.position`,
      args: [matchId],
    },
  ];

  let results;
  try {
    results = await db.batch(statements, 'write');
  } catch (err) {
    // Lost a race with a delete: report it the same way as the check above.
    const now = await checkMatchOwner(db, matchId, userId);
    if (now !== 'ok') return { status: now };
    throw err;
  }

  const playerRows = results[results.length - 1].rows;
  return {
    status: 'ok',
    matchId,
    players: playerRows.map((r) => ({ id: Number(r.id), username: String(r.username) })),
  };
}

/**
 * Delete a match recorded by `userId` and its player links in one atomic
 * write batch. Returns `not_found` or `forbidden` without deleting anything
 * when the match does not exist or another user recorded it. Users created
 * as guests for the match are kept: they may play in other matches.
 */
export async function deleteMatch(
  db: Client,
  matchId: number,
  userId: number
): Promise<MatchChange<{ matchId: number }>> {
  const access = await checkMatchOwner(db, matchId, userId);
  if (access !== 'ok') return { status: access };

  // Both statements repeat the owner check, so a match that changed after
  // the check above is left alone, links included.
  const [, deleted] = await db.batch(
    [
      {
        sql: `DELETE FROM match_players
              WHERE match_id = (SELECT id FROM matches WHERE id = ? AND created_by = ?)`,
        args: [matchId, userId],
      },
      { sql: 'DELETE FROM matches WHERE id = ? AND created_by = ?', args: [matchId, userId] },
    ],
    'write'
  );
  if (deleted.rowsAffected === 0) {
    const now = await checkMatchOwner(db, matchId, userId);
    return { status: now === 'ok' ? 'not_found' : now };
  }
  return { status: 'ok', matchId };
}

/**
 * The players of each listed match in slot order (team 1 player 1, team 1
 * player 2, team 2 player 1, team 2 player 2), keyed by match id. Each link
 * is placed by its own team and position. Only matches with all four slots
 * linked are included: legacy matches can have no links, or fewer than four
 * when the backfill dropped a duplicate name, and callers fall back to the
 * names stored on the match row for those.
 */
export async function getMatchPlayerIds(
  db: Client,
  matchIds: number[]
): Promise<Map<number, { id: number; username: string }[]>> {
  const byMatch = new Map<number, { id: number; username: string }[]>();
  if (matchIds.length === 0) return byMatch;
  const { rows } = await db.execute({
    sql: `SELECT mp.match_id, mp.team, mp.position, u.id, u.username
          FROM match_players mp JOIN users u ON u.id = mp.user_id
          WHERE mp.match_id IN (${matchIds.map(() => '?').join(', ')})`,
    args: matchIds,
  });
  const slots = new Map<number, ({ id: number; username: string } | undefined)[]>();
  for (const r of rows) {
    const matchId = Number(r.match_id);
    const index = (Number(r.team) - 1) * 2 + (Number(r.position) - 1);
    const list = slots.get(matchId) ?? [undefined, undefined, undefined, undefined];
    list[index] = { id: Number(r.id), username: String(r.username) };
    slots.set(matchId, list);
  }
  for (const [matchId, list] of slots) {
    const players = list.filter((p): p is { id: number; username: string } => p !== undefined);
    if (players.length === 4) byMatch.set(matchId, players);
  }
  return byMatch;
}

/**
 * The columns of a match row that the API returns, in table order. Listed
 * rather than `m.*` so that internal columns such as client_id (the
 * idempotency key) stay out of responses.
 */
const MATCH_COLUMNS = `m.id, m.team1_player1, m.team1_player2, m.team2_player1, m.team2_player2,
       m.team1_sets, m.team2_sets, m.created_by, m.created_at`;

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 50;

export type Pagination = { page: number; pageSize: number };

export type PaginationParse =
  | { ok: true; pagination: Pagination }
  | { ok: false; error: string };

export type MatchPage = Pagination & { matches: Row[]; total: number };

function parsePositiveInt(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 1 ? n : null;
}

/**
 * Read `page` (1-based) and `pageSize` query values. Missing values take the
 * defaults (page 1, 50 per page, the old unpaged behaviour). Values that are
 * not whole numbers of at least 1 are rejected; a `pageSize` above
 * MAX_PAGE_SIZE is capped rather than rejected.
 */
export function parsePagination(page: string | null, pageSize: string | null): PaginationParse {
  let p = 1;
  if (page !== null) {
    const n = parsePositiveInt(page.trim());
    if (n === null) return { ok: false, error: 'page must be a whole number of at least 1' };
    p = n;
  }

  let size = DEFAULT_PAGE_SIZE;
  if (pageSize !== null) {
    const n = parsePositiveInt(pageSize.trim());
    if (n === null) return { ok: false, error: 'pageSize must be a whole number of at least 1' };
    size = Math.min(n, MAX_PAGE_SIZE);
  }

  return { ok: true, pagination: { page: p, pageSize: size } };
}

/**
 * One page of matches, newest first, with the username of whoever recorded
 * each and the total number of matches. Ties on created_at are broken by id
 * so that paging visits every match exactly once. A page past the end returns
 * no matches. Callers pass validated values (see parsePagination); a pageSize
 * above MAX_PAGE_SIZE is capped here as well.
 */
export async function listMatchesPage(
  db: Client,
  { page, pageSize }: Pagination
): Promise<MatchPage> {
  const size = Math.min(Math.max(1, Math.floor(pageSize)), MAX_PAGE_SIZE);
  const p = Math.max(1, Math.floor(page));
  const [countResult, pageResult] = await db.batch(
    [
      // Same join as the page query, so total always matches what paging shows.
      'SELECT COUNT(*) AS n FROM matches m JOIN users u ON m.created_by = u.id',
      {
        sql: `SELECT ${MATCH_COLUMNS}, u.username as recorded_by
              FROM matches m
              JOIN users u ON m.created_by = u.id
              ORDER BY m.created_at DESC, m.id DESC
              LIMIT ? OFFSET ?`,
        args: [size, (p - 1) * size],
      },
    ],
    'read'
  );
  return {
    matches: pageResult.rows,
    total: Number(countResult.rows[0].n),
    page: p,
    pageSize: size,
  };
}
