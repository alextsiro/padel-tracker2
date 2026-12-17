import type { Client } from '@libsql/client';
import { NextRequest, NextResponse } from 'next/server';
import type { JWTPayload } from './auth';
import { getDb } from './db';
import {
  deleteLiveMatch,
  deleteStaleLiveMatches,
  MAX_LIVE_MATCH_KEY_LENGTH,
  upsertLiveMatchUnlessSaved,
  type LiveMatchPlayers,
  type LivePlayer,
} from './live-matches';
import { MAX_SETS } from './matches';
import { guestEmailFor, nameLengthError, normalizeUsername } from './players';

// The write side of live matches (#189): POST /api/watch/live starts or
// updates the caller's live match, POST /api/watch/live/end ends it. The
// route files only wrap these handlers in withAuth, so the reading endpoints
// (#190) can live next to them without touching this logic. Storage is in
// lib/live-matches.ts; this module validates the request first, because the
// storage helpers only check shape.

/** The score of a live match as stored (team 1 is the scorer and the partner). */
export interface LiveMatchState {
  /** Display point values, e.g. "40" and "AD", or tie-break points ("6"). */
  points: [string, string];
  games: [number, number];
  sets: [number, number];
  /** The serving team. */
  server: 1 | 2;
  tieBreak: boolean;
  finished: boolean;
}

/** Longest display value of `state.points` ("AD", "40", tie-break "12"). */
export const MAX_POINTS_LENGTH = 8;
/** Most games one team may have in a set (long advantage sets included). */
export const MAX_GAMES = 99;
/** Stale live matches are removed at most this often per server process. */
export const STALE_CLEANUP_INTERVAL_MS = 60 * 1000;

const SLOTS = ['partner', 'opponent1', 'opponent2'] as const;

type Parse<T> = { ok: true; value: T } | { ok: false; error: string };

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * The match key of a live request body: the same rule as the idempotency key
 * of POST /api/matches (parseClientId(): 1 to 64 Unicode code points,
 * compared exactly), and also at most 64 UTF-16 code units, which the
 * storage helper requires. The watch's keys are 33 ASCII characters.
 */
export function parseLiveKey(body: unknown): Parse<string> {
  const key = asRecord(body)?.key;
  if (key == null) return { ok: false, error: 'key is required' };
  if (typeof key !== 'string') return { ok: false, error: 'key must be a string' };
  const length = [...key].length;
  if (length < 1 || length > MAX_LIVE_MATCH_KEY_LENGTH || key.length > MAX_LIVE_MATCH_KEY_LENGTH) {
    return { ok: false, error: `key must be 1 to ${MAX_LIVE_MATCH_KEY_LENGTH} characters` };
  }
  return { ok: true, value: key };
}

function isWhole(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max;
}

function pair<T>(value: unknown, read: (item: unknown) => T | null): [T, T] | null {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const first = read(value[0]);
  const second = read(value[1]);
  return first === null || second === null ? null : [first, second];
}

/** A display point value: a short string, or a whole number (tie-break). */
function readPoints(item: unknown): string | null {
  if (typeof item === 'string') {
    return item.length >= 1 && item.length <= MAX_POINTS_LENGTH ? item : null;
  }
  return isWhole(item, 10 ** MAX_POINTS_LENGTH - 1) ? String(item) : null;
}

/**
 * Validate `state` field by field. Every field is required; unknown fields
 * are dropped. Numbers sent as points are stored as strings.
 */
export function parseLiveState(raw: unknown): Parse<LiveMatchState> {
  const s = asRecord(raw);
  if (!s) return { ok: false, error: 'state must be an object' };

  const points = pair(s.points, readPoints);
  if (!points) {
    return { ok: false, error: `state.points must be two scores of 1 to ${MAX_POINTS_LENGTH} characters` };
  }
  const games = pair(s.games, (n) => (isWhole(n, MAX_GAMES) ? n : null));
  if (!games) return { ok: false, error: `state.games must be two whole numbers from 0 to ${MAX_GAMES}` };
  const sets = pair(s.sets, (n) => (isWhole(n, MAX_SETS) ? n : null));
  if (!sets) return { ok: false, error: `state.sets must be two whole numbers from 0 to ${MAX_SETS}` };
  if (s.server !== 1 && s.server !== 2) return { ok: false, error: 'state.server must be 1 or 2' };
  if (typeof s.tieBreak !== 'boolean') return { ok: false, error: 'state.tieBreak must be true or false' };
  if (typeof s.finished !== 'boolean') return { ok: false, error: 'state.finished must be true or false' };

  return {
    ok: true,
    value: { points, games, sets, server: s.server, tieBreak: s.tieBreak, finished: s.finished },
  };
}

/**
 * The shape of `players`: each of partner, opponent1 and opponent2 is
 * `{ "userId": <positive integer> }` (other fields dropped) or a guest name
 * string, normalised and checked with the player name rules. Accounts are
 * checked by checkLivePlayers().
 */
export function parseLivePlayers(raw: unknown): Parse<LiveMatchPlayers> {
  const p = asRecord(raw);
  if (!p) return { ok: false, error: 'players must be an object with partner, opponent1 and opponent2' };

  const players: Partial<LiveMatchPlayers> = {};
  for (const slot of SLOTS) {
    const label = `players.${slot}`;
    const value = p[slot];
    if (value == null) return { ok: false, error: `${label} is required` };
    if (typeof value === 'string') {
      const name = normalizeUsername(value);
      const error = nameLengthError(name, label);
      if (error) return { ok: false, error };
      players[slot] = { guestName: name };
      continue;
    }
    const userId = asRecord(value)?.userId;
    if (typeof userId !== 'number' || !Number.isSafeInteger(userId) || userId <= 0) {
      return { ok: false, error: `${label} must be {"userId": <id>} or a guest name` };
    }
    players[slot] = { userId };
  }
  return { ok: true, value: players as LiveMatchPlayers };
}

/**
 * Check the players against the database for scorer `callerId`: every
 * `userId` is an existing registered account (not a guest) other than the
 * caller, and the four players are different people. Guest names are
 * compared the way POST /api/matches compares new guests, by the caller's
 * guest email, so "Ann Lee" and "ann-lee" are the same guest. Returns the
 * error message, or null when the players are fine.
 */
export async function checkLivePlayers(
  db: Client,
  players: LiveMatchPlayers,
  callerId: number
): Promise<string | null> {
  const ids = SLOTS.flatMap((slot) => {
    const player: LivePlayer = players[slot];
    return 'userId' in player ? [player.userId] : [];
  });
  const found = new Map<number, boolean>();
  if (ids.length > 0) {
    const { rows } = await db.execute({
      sql: `SELECT id, COALESCE(is_guest, 0) AS is_guest FROM users
            WHERE id IN (${ids.map(() => '?').join(', ')})`,
      args: ids,
    });
    for (const row of rows) found.set(Number(row.id), Number(row.is_guest) !== 0);
  }

  const keys = [`id:${callerId}`];
  for (const slot of SLOTS) {
    const player = players[slot];
    const label = `players.${slot}`;
    if ('userId' in player) {
      if (player.userId === callerId) return `${label} cannot be you; you are the scorer`;
      const isGuest = found.get(player.userId);
      if (isGuest === undefined) return `${label}: no player with id ${player.userId}`;
      if (isGuest) return `${label}: player ${player.userId} is a guest; send the guest's name instead`;
      keys.push(`id:${player.userId}`);
    } else {
      keys.push(`guest:${guestEmailFor(player.guestName, callerId)}`);
    }
  }
  if (new Set(keys).size !== keys.length) return 'All four players must be different people';
  return null;
}

let nextStaleCleanup = 0;

/**
 * Remove stale live matches, at most once per STALE_CLEANUP_INTERVAL_MS in
 * this process, so a watch sending a score every point does not add a
 * delete to each request. Never fails the request: an error is logged.
 */
export async function cleanUpStaleLiveMatches(db: Client, now: number = Date.now()): Promise<void> {
  if (now < nextStaleCleanup) return;
  nextStaleCleanup = now + STALE_CLEANUP_INTERVAL_MS;
  try {
    await deleteStaleLiveMatches(db, now);
  } catch (err) {
    console.error('Failed to delete stale live matches:', err);
  }
}

async function readJson(req: NextRequest): Promise<Parse<unknown>> {
  try {
    return { ok: true, value: await req.json() };
  } catch {
    return { ok: false, error: 'Invalid JSON body' };
  }
}

function badRequest(error: string): NextResponse {
  return NextResponse.json({ error }, { status: 400 });
}

/**
 * POST /api/watch/live: starts or updates the caller's live match with
 * `key`. Body `{ key, players: { partner, opponent1, opponent2 }, state }`;
 * answers `{ id }` (200). A key under which the caller already saved a
 * match is refused with 409 (a late update after the match was submitted),
 * and its live row, if any, is removed (a failed delete is logged and the
 * answer stays 409).
 */
export async function startLiveMatch(req: NextRequest, user: JWTPayload): Promise<NextResponse> {
  const body = await readJson(req);
  if (!body.ok) return badRequest(body.error);
  const b = asRecord(body.value);
  if (!b) return badRequest('Body must be a JSON object');

  const key = parseLiveKey(b);
  if (!key.ok) return badRequest(key.error);
  const players = parseLivePlayers(b.players);
  if (!players.ok) return badRequest(players.error);
  const state = parseLiveState(b.state);
  if (!state.ok) return badRequest(state.error);

  try {
    const db = await getDb();
    await cleanUpStaleLiveMatches(db);
    const playerError = await checkLivePlayers(db, players.value, user.userId);
    if (playerError) return badRequest(playerError);

    // One statement checks for a saved match with this key and upserts, so
    // a concurrent match save cannot leave a live row behind (#201).
    const id = await upsertLiveMatchUnlessSaved(db, {
      scorerId: user.userId,
      clientKey: key.value,
      players: players.value,
      state: state.value,
    });
    if (id === null) {
      // Nothing was written; remove a live row left from before #201. The
      // match is saved, so a failed delete is logged and the watch still
      // gets 409 and stops publishing (#205).
      try {
        await deleteLiveMatch(db, user.userId, key.value);
      } catch (err) {
        console.error('Failed to delete the live match of a saved match:', err);
      }
      return NextResponse.json({ error: 'Match already saved' }, { status: 409 });
    }
    return NextResponse.json({ id });
  } catch (err) {
    console.error('Failed to save live match:', err);
    return NextResponse.json({ error: 'Failed to save live match' }, { status: 500 });
  }
}

/**
 * POST /api/watch/live/end: deletes the caller's live match with `key`.
 * Body `{ key }`; answers `{ ok: true }` (200) whether or not it existed.
 */
export async function endLiveMatch(req: NextRequest, user: JWTPayload): Promise<NextResponse> {
  const body = await readJson(req);
  if (!body.ok) return badRequest(body.error);
  const key = parseLiveKey(body.value);
  if (!key.ok) return badRequest(key.error);

  try {
    const db = await getDb();
    await cleanUpStaleLiveMatches(db);
    await deleteLiveMatch(db, user.userId, key.value);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Failed to end live match:', err);
    return NextResponse.json({ error: 'Failed to end live match' }, { status: 500 });
  }
}
