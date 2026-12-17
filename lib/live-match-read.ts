import type { Client } from '@libsql/client';
import { hasActiveDevice } from './devices';
import { getLiveMatchForPlayer, listLiveMatchesForPlayer } from './live-matches';
import { watchName } from './stats';

// Reading live matches from the other players' watches (#190): the list that
// drives the watch's "Live match" menu entry and the read-only score of one
// match. Read-only: stale rows are filtered out by the #188 helpers, never
// deleted here. Names are cut with watchName() so both responses stay well
// under the 2 KB budget of the watch endpoints.

/** One entry of GET /api/watch/live. */
export interface WatchLiveListItem {
  id: number;
  /** The scorer's username, shortened with watchName(). */
  scorer: string;
}

/** The score fields of a live match, as stored by POST /api/watch/live (#189). */
const STATE_FIELDS = ['points', 'games', 'sets', 'server', 'tieBreak', 'finished'] as const;
type StateField = (typeof STATE_FIELDS)[number];

/** GET /api/watch/live/{id}. */
export type WatchLiveMatch = {
  /** The caller's team: 1 = scorer and partner, 2 = opponents. */
  myTeam: 1 | 2;
  /** Watch-length names by team: [[scorer, partner], [opponent1, opponent2]]. */
  names: [[string, string], [string, string]];
  /** Milliseconds since the epoch. */
  updatedAt: number;
} & Record<StateField, unknown>;

/**
 * The fresh live matches in which `userId` is the partner or an opponent,
 * newest first, at most LIVE_MATCH_LIST_LIMIT. Empty unless the user has a
 * linked watch (an unexpired `devices` row), so a web session of a user
 * without one gets nothing.
 */
export async function listWatchLiveMatches(
  db: Client,
  userId: number,
  now: number = Date.now()
): Promise<WatchLiveListItem[]> {
  if (!(await hasActiveDevice(db, userId, now))) return [];
  const matches = await listLiveMatchesForPlayer(db, userId, now);
  return matches.map((m) => ({ id: m.id, scorer: watchName(m.scorerName) }));
}

/**
 * Parse a live match id from a URL segment: a positive whole number without
 * leading zeros, `+` or decimals. Returns null when it is malformed.
 */
export function parseLiveMatchId(raw: string): number | null {
  if (!/^[1-9]\d*$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}

/**
 * Live match `id` as seen by `userId`, or null when it does not exist, has
 * ended, is stale, or the user is not its partner or an opponent (one answer
 * for all, so ids cannot be probed).
 */
export async function getWatchLiveMatch(
  db: Client,
  id: number,
  userId: number,
  now: number = Date.now()
): Promise<WatchLiveMatch | null> {
  const view = await getLiveMatchForPlayer(db, id, userId, now);
  if (!view) return null;
  const state = (view.state !== null && typeof view.state === 'object' ? view.state : {}) as Record<string, unknown>;
  const [[scorer, partner], [opponent1, opponent2]] = view.names;
  const result = {
    myTeam: view.myTeam,
    names: [
      [watchName(scorer), watchName(partner)],
      [watchName(opponent1), watchName(opponent2)],
    ],
    updatedAt: view.updatedAt,
  } as WatchLiveMatch;
  for (const field of STATE_FIELDS) result[field] = state[field] ?? null;
  return result;
}
