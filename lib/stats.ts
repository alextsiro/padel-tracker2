import type { Client } from '@libsql/client';
import { findOrCreatePlayer } from './players';

export type LeaderboardEntry = {
  user_id: number;
  player_name: string;
  matches_played: number;
  wins: number;
  draws: number;
  losses: number;
  sets_for: number;
  sets_against: number;
  set_difference: number;
  win_percentage: number;
  points: number;
};

type MatchPlayerRow = {
  user_id: number;
  username: string;
  team: number;
  team1_sets: number;
  team2_sets: number;
};

/**
 * Aggregate match results per user via match_players.
 * Falls back to free-text match columns only for orphan rows without links.
 */
export async function computeLeaderboard(db: Client): Promise<LeaderboardEntry[]> {
  const { rows } = await db.execute(`
    SELECT
      mp.user_id as user_id,
      u.username as username,
      mp.team as team,
      m.team1_sets as team1_sets,
      m.team2_sets as team2_sets
    FROM match_players mp
    JOIN matches m ON m.id = mp.match_id
    JOIN users u ON u.id = mp.user_id
  `);

  const typed = rows as unknown as MatchPlayerRow[];

  type Acc = {
    user_id: number;
    player_name: string;
    wins: number;
    losses: number;
    draws: number;
    setsFor: number;
    setsAgainst: number;
  };

  const stats: Record<number, Acc> = {};

  for (const row of typed) {
    const id = Number(row.user_id);
    if (!stats[id]) {
      stats[id] = {
        user_id: id,
        player_name: String(row.username),
        wins: 0,
        losses: 0,
        draws: 0,
        setsFor: 0,
        setsAgainst: 0,
      };
    }
    const s = stats[id];
    const forSets = row.team === 1 ? Number(row.team1_sets) : Number(row.team2_sets);
    const againstSets = row.team === 1 ? Number(row.team2_sets) : Number(row.team1_sets);
    s.setsFor += forSets;
    s.setsAgainst += againstSets;
    if (forSets > againstSets) s.wins++;
    else if (forSets < againstSets) s.losses++;
    else s.draws++;
  }

  // Legacy fallback: matches with no match_players rows
  const { rows: orphanMatches } = await db.execute(`
    SELECT m.id, m.team1_player1, m.team1_player2, m.team2_player1, m.team2_player2,
           m.team1_sets, m.team2_sets
    FROM matches m
    WHERE NOT EXISTS (SELECT 1 FROM match_players mp WHERE mp.match_id = m.id)
  `);

  // Legacy rows are keyed by the lowercased name itself, so two different
  // names can never share a row (a character-code sum merged anagrams, #44).
  const legacy = new Map<string, Acc>();

  for (const m of orphanMatches) {
    const slots: { name: string; team: number }[] = [
      { name: String(m.team1_player1), team: 1 },
      { name: String(m.team1_player2), team: 1 },
      { name: String(m.team2_player1), team: 2 },
      { name: String(m.team2_player2), team: 2 },
    ];
    // A match counts at most once per distinct lowercased name (#61). When a
    // name fills more than one slot, the first slot in the order above wins:
    // team 1 before team 2, so a name on both teams counts for team 1. This is
    // the rule backfillMatchPlayers applies (it walks the slots in the same
    // order and skips a second link for the same player), so the totals are
    // the same before and after a backfill.
    const counted = new Set<string>();
    for (const slot of slots) {
      const key = slot.name.toLowerCase();
      if (counted.has(key)) continue;
      counted.add(key);
      let s = legacy.get(key);
      if (!s) {
        s = {
          user_id: 0, // assigned below, once all legacy names are known
          player_name: slot.name,
          wins: 0,
          losses: 0,
          draws: 0,
          setsFor: 0,
          setsAgainst: 0,
        };
        legacy.set(key, s);
      }
      const forSets = slot.team === 1 ? Number(m.team1_sets) : Number(m.team2_sets);
      const againstSets = slot.team === 1 ? Number(m.team2_sets) : Number(m.team1_sets);
      s.setsFor += forSets;
      s.setsAgainst += againstSets;
      if (forSets > againstSets) s.wins++;
      else if (forSets < againstSets) s.losses++;
      else s.draws++;
    }
  }

  // Synthetic ids: the n-th distinct lowercased legacy name, in code-unit
  // order (locale-independent), gets -n. Ids are negative, distinct per name,
  // and identical on every call over the same data. An id can shift when the
  // set of legacy names changes (a name is added, removed or backfilled), so
  // clients must not store synthetic ids as lasting player references.
  // Map keys are unique, so the comparator never needs to return 0.
  const legacyRows = [...legacy.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
  legacyRows.forEach(([, s], index) => {
    s.user_id = -(index + 1);
    stats[s.user_id] = s;
  });

  return Object.values(stats)
    .map((s) => {
      const matchesPlayed = s.wins + s.losses + s.draws;
      return {
        user_id: s.user_id,
        player_name: s.player_name,
        matches_played: matchesPlayed,
        wins: s.wins,
        draws: s.draws,
        losses: s.losses,
        sets_for: s.setsFor,
        sets_against: s.setsAgainst,
        set_difference: s.setsFor - s.setsAgainst,
        win_percentage: matchesPlayed > 0 ? (s.wins / matchesPlayed) * 100 : 0,
        points: s.wins * 3 + s.draws,
      };
    })
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.set_difference - a.set_difference ||
        b.sets_for - a.sets_for ||
        a.player_name.localeCompare(b.player_name)
    );
}

/** Link existing free-text match rows to users via match_players. */
export async function backfillMatchPlayers(db: Client): Promise<number> {
  const { rows: matches } = await db.execute(`
    SELECT id, team1_player1, team1_player2, team2_player1, team2_player2
    FROM matches m
    WHERE NOT EXISTS (SELECT 1 FROM match_players mp WHERE mp.match_id = m.id)
  `);

  let linked = 0;
  for (const m of matches) {
    const slots: { name: string; team: number; position: number }[] = [
      { name: String(m.team1_player1), team: 1, position: 1 },
      { name: String(m.team1_player2), team: 1, position: 2 },
      { name: String(m.team2_player1), team: 2, position: 1 },
      { name: String(m.team2_player2), team: 2, position: 2 },
    ];

    const seen = new Set<number>();
    for (const slot of slots) {
      const player = await findOrCreatePlayer(db, slot.name);
      if (seen.has(player.id)) {
        // Duplicate name in same match — keep text display but skip second link
        continue;
      }
      seen.add(player.id);
      await db.execute({
        sql: `INSERT INTO match_players (match_id, user_id, team, position) VALUES (?, ?, ?, ?)`,
        args: [m.id, player.id, slot.team, slot.position],
      });
    }
    linked++;
  }
  return linked;
}
