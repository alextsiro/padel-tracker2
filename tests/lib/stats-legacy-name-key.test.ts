import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Client } from '@libsql/client';
import { freshDb, insertMatch } from '../helpers';
import { findOrCreatePlayer } from '../../lib/players';
import { backfillMatchPlayers, computeLeaderboard, type LeaderboardEntry } from '../../lib/stats';

// Guests are hashed at bcrypt cost 4 instead of 10, so creating dozens of
// them stays fast on a busy machine (#122). No test here checks a password.
vi.mock('bcryptjs', () => import('../fast-bcrypt'));

// Own file, so its own database (#72): legacy names that differ only in
// surrounding whitespace or in non-ASCII case must be one player both before
// and after backfillMatchPlayers.
let db: Client;
let creator: number;
let emileId: number;

beforeAll(async () => {
  db = await freshDb();
  creator = (await findOrCreatePlayer(db, 'KeyCreator')).id;
  // A registered (non-guest) user whose name has a non-ASCII capital. SQLite
  // LOWER only folds ASCII, so a SQL lookup of "émile" does not find "Émile".
  const reg = await db.execute({
    sql: `INSERT INTO users (username, username_key, email, password, is_guest) VALUES (?, ?, ?, ?, 0)`,
    args: ['Émile', 'émile', 'emile@test.com', 'hash'],
  });
  emileId = Number(reg.lastInsertRowid);

  // "Ivy" and "Ivy " (trailing space) are one player.
  await insertMatch(db, ['Ivy', 'KeyAx', 'KeyBo', 'KeyCy'], [2, 0], creator);
  await insertMatch(db, ['KeyDi', 'KeyEd', 'Ivy ', 'KeyFi'], [2, 1], creator);
  // Both spellings in one match, on both teams: counts once, for team 1.
  await insertMatch(db, ['  Ivy', 'KeyGu', 'Ivy ', 'KeyHa'], [1, 1], creator);
  // "Émile" and "émile" differ only in a non-ASCII capital; both are the
  // registered user "Émile".
  await insertMatch(db, ['Émile', 'KeyIo', 'KeyJu', 'KeyKa'], [2, 1], creator);
  await insertMatch(db, ['KeyLu', 'KeyMo', 'émile', 'KeyNi'], [0, 2], creator);
  // A legacy-only name in both cases ("Ölga" has no user yet).
  await insertMatch(db, ['ölga', 'KeyOx', 'KeyPa', 'KeyQi'], [2, 0], creator);
  await insertMatch(db, ['KeyRu', 'KeySa', 'Ölga', 'KeyTe'], [1, 2], creator);
});

/** Totals per trimmed, lowercased name, sorted, without the (changing) user_id. */
function totals(board: LeaderboardEntry[]): [string, Partial<LeaderboardEntry>][] {
  return board
    .map((e): [string, Partial<LeaderboardEntry>] => {
      const rest: Partial<LeaderboardEntry> = { ...e };
      delete rest.user_id;
      delete rest.player_name;
      return [e.player_name.trim().toLowerCase(), rest];
    })
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

describe('legacy name key (#72)', () => {
  it('groups legacy names that differ only in surrounding whitespace', async () => {
    const board = await computeLeaderboard(db);
    const ivys = board.filter((e) => e.player_name.trim().toLowerCase() === 'ivy');
    expect(ivys).toHaveLength(1);
    expect(ivys[0]).toMatchObject({
      player_name: 'Ivy',
      matches_played: 3,
      wins: 1,
      draws: 1,
      losses: 1,
      sets_for: 4,
      sets_against: 3,
    });
  });

  it('groups legacy names that differ only in non-ASCII case', async () => {
    const board = await computeLeaderboard(db);
    const emiles = board.filter((e) => e.player_name.toLowerCase() === 'émile');
    expect(emiles).toHaveLength(1);
    expect(emiles[0]).toMatchObject({ matches_played: 2, wins: 2, sets_for: 4, sets_against: 1 });
  });

  it('gives the same totals before and after backfillMatchPlayers', async () => {
    const before = await computeLeaderboard(db);
    expect(await backfillMatchPlayers(db)).toBe(7);
    const after = await computeLeaderboard(db);
    expect(after.every((e) => e.user_id > 0)).toBe(true);
    expect(totals(after)).toEqual(totals(before));
    expect(after).toHaveLength(before.length);
  });

  it('links every spelling of a name to one user', async () => {
    const { rows } = await db.execute(
      `SELECT u.username, COUNT(*) as n FROM match_players mp JOIN users u ON u.id = mp.user_id
       WHERE LOWER(u.username) LIKE '%ivy%' OR u.username LIKE '%mile' OR u.username LIKE '%lga'
       GROUP BY u.id ORDER BY u.username`
    );
    expect(rows.map((r) => [String(r.username), Number(r.n)])).toEqual([
      ['Ivy', 3],
      ['Émile', 2],
      ['ölga', 2], // guest named after the first spelling backfilled
    ]);
    const after = await computeLeaderboard(db);
    expect(after.find((e) => e.user_id === emileId)).toMatchObject({
      player_name: 'Émile',
      matches_played: 2,
    });
  });
});
