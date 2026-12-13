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

  for (const m of orphanMatches) {
    const slots: { name: string; team: number }[] = [
      { name: String(m.team1_player1), team: 1 },
      { name: String(m.team1_player2), team: 1 },
      { name: String(m.team2_player1), team: 2 },
      { name: String(m.team2_player2), team: 2 },
    ];
    for (const slot of slots) {
      // Key by lowercase name for legacy text-only aggregation
      const key = `name:${slot.name.toLowerCase()}`;
      const syntheticId = -Math.abs(
        Array.from(key).reduce((a, c) => a + c.charCodeAt(0), 0)
      );
      if (!stats[syntheticId]) {
        stats[syntheticId] = {
          user_id: syntheticId,
          player_name: slot.name,
          wins: 0,
          losses: 0,
          draws: 0,
          setsFor: 0,
          setsAgainst: 0,
        };
      }
      const s = stats[syntheticId];
      const forSets = slot.team === 1 ? Number(m.team1_sets) : Number(m.team2_sets);
      const againstSets = slot.team === 1 ? Number(m.team2_sets) : Number(m.team1_sets);
      s.setsFor += forSets;
      s.setsAgainst += againstSets;
      if (forSets > againstSets) s.wins++;
      else if (forSets < againstSets) s.losses++;
      else s.draws++;
    }
  }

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
