import type { Client, InStatement, InValue, Row } from '@libsql/client';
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

/**
 * Look up the four players, check they are four different people, then
 * create any new guests and write the match and its four player links in one
 * atomic write batch. Throws `MatchInputError` for bad players; any other
 * error is a database failure. Either way nothing is left behind: no match,
 * no links and no new guest.
 */
export async function recordMatch(
  db: Client,
  input: MatchInput,
  createdBy: number
): Promise<RecordedMatch> {
  let slots: PlayerLookup[];
  try {
    slots = await Promise.all([
      lookupPlayer(db, input.team1_player1),
      lookupPlayer(db, input.team1_player2),
      lookupPlayer(db, input.team2_player1),
      lookupPlayer(db, input.team2_player2),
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
  type SqlValue = { sql: string; args: InValue[] };
  const ids = slots.map((s): SqlValue =>
    'player' in s ? { sql: '?', args: [s.player.id] } : guestIdExpression(s.guest)
  );
  const names = slots.map((s, i): SqlValue =>
    'player' in s
      ? { sql: '?', args: [s.player.username] }
      : { sql: `(SELECT username FROM users WHERE id = ${ids[i].sql})`, args: ids[i].args }
  );
  const positions = [
    { team: 1, position: 1 },
    { team: 1, position: 2 },
    { team: 2, position: 1 },
    { team: 2, position: 2 },
  ];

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
            (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by)
            VALUES (${names.map((n) => n.sql).join(', ')}, ?, ?, ?)`,
      args: [...names.flatMap((n) => n.args), input.team1Sets, input.team2Sets, createdBy],
    },
    ...positions.map(({ team, position }, i) => ({
      sql: `INSERT INTO match_players (match_id, user_id, team, position)
            VALUES ((SELECT MAX(id) FROM matches), ${ids[i].sql}, ?, ?)`,
      args: [...ids[i].args, team, position],
    })),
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
        sql: `SELECT m.*, u.username as recorded_by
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
