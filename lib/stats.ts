import type { Client } from '@libsql/client';
import {
  findOrCreatePlayer,
  legacyNameKey,
  lookupPlayer,
  normalizeUsername,
  type PlayerRef,
} from './players';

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

  // Legacy rows are keyed by legacyNameKey(name): the trimmed, whitespace-
  // collapsed name, lowercased with JavaScript toLowerCase() (Unicode case
  // folding). backfillMatchPlayers() links names by the same key, so the
  // totals are the same before and after a backfill (#72). Two different
  // names never share a row (a character-code sum merged anagrams, #44).
  const legacy = new Map<string, Acc>();

  for (const m of orphanMatches) {
    const slots: { name: string; team: number }[] = [
      { name: String(m.team1_player1), team: 1 },
      { name: String(m.team1_player2), team: 1 },
      { name: String(m.team2_player1), team: 2 },
      { name: String(m.team2_player2), team: 2 },
    ];
    // A match counts at most once per distinct name key (#61). When a
    // name fills more than one slot, the first slot in the order above wins:
    // team 1 before team 2, so a name on both teams counts for team 1. This is
    // the rule backfillMatchPlayers applies (it walks the slots in the same
    // order and skips a second link for the same player), so the totals are
    // the same before and after a backfill.
    const counted = new Set<string>();
    for (const slot of slots) {
      const key = legacyNameKey(slot.name);
      if (counted.has(key)) continue;
      counted.add(key);
      let s = legacy.get(key);
      if (!s) {
        s = {
          user_id: 0, // assigned below, once all legacy names are known
          // First spelling seen, trimmed the way the backfill stores it.
          player_name: normalizeUsername(slot.name),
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

  // Synthetic ids: the n-th distinct legacy name key, in code-unit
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

/**
 * Link existing free-text match rows to users via match_players.
 *
 * Names are matched to users by legacyNameKey() (trim, collapse whitespace,
 * JavaScript toLowerCase()), the key the legacy fallback in
 * computeLeaderboard() groups by, so every spelling with one key links to one
 * user and the totals do not change (#72). The match is done in JavaScript
 * because SQLite LOWER() only folds ASCII. When several users share a key,
 * the oldest (lowest id) wins; a key with no user gets a guest from
 * findOrCreatePlayer(), named after its first spelling.
 *
 * Each match is linked whole or not at all (#80). All four slots are resolved
 * first without writing; a name that the player name rules reject (shorter
 * than 2 or longer than 40 characters after trimming) leaves the match
 * unlinked, so it keeps counting for all its players through the legacy
 * fallback, and the backfill goes on with the next match. Only then are the
 * match's new guests created and its links written in one write batch.
 * Returns the number of matches linked.
 */
export async function backfillMatchPlayers(db: Client): Promise<number> {
  const { rows: matches } = await db.execute(`
    SELECT id, team1_player1, team1_player2, team2_player1, team2_player2
    FROM matches m
    WHERE NOT EXISTS (SELECT 1 FROM match_players mp WHERE mp.match_id = m.id)
  `);
  if (matches.length === 0) return 0;

  const byKey = new Map<string, PlayerRef>();
  const { rows: users } = await db.execute(`SELECT id, username FROM users ORDER BY id`);
  for (const u of users) {
    const key = legacyNameKey(String(u.username));
    if (!byKey.has(key)) byKey.set(key, { id: Number(u.id), username: String(u.username) });
  }

  let linked = 0;
  for (const m of matches) {
    const slots: { name: string; team: number; position: number }[] = [
      { name: String(m.team1_player1), team: 1, position: 1 },
      { name: String(m.team1_player2), team: 1, position: 2 },
      { name: String(m.team2_player1), team: 2, position: 1 },
      { name: String(m.team2_player2), team: 2, position: 2 },
    ];

    // Resolve every slot before writing anything. A name with no user yet
    // goes through lookupPlayer(), which checks it with the rules
    // findOrCreatePlayer() applies but creates nothing.
    const pending = new Map<string, PlayerRef | null>(); // null: guest to create
    let unlinkable = false;
    for (const slot of slots) {
      const key = legacyNameKey(slot.name);
      if (byKey.has(key) || pending.has(key)) continue;
      try {
        const found = await lookupPlayer(db, slot.name);
        pending.set(key, 'player' in found ? found.player : null);
      } catch (err) {
        console.warn(`match_players backfill skipped match ${String(m.id)}:`, err);
        unlinkable = true;
        break;
      }
    }
    if (unlinkable) continue;

    // Every slot is valid: create the missing guests, then link the match.
    for (const slot of slots) {
      const key = legacyNameKey(slot.name);
      if (byKey.has(key)) continue;
      byKey.set(key, pending.get(key) ?? (await findOrCreatePlayer(db, slot.name)));
    }

    const seen = new Set<number>();
    const links = [];
    for (const slot of slots) {
      const player = byKey.get(legacyNameKey(slot.name)) as PlayerRef;
      if (seen.has(player.id)) {
        // Duplicate name in same match — keep text display but skip second link
        continue;
      }
      seen.add(player.id);
      links.push({
        sql: `INSERT INTO match_players (match_id, user_id, team, position) VALUES (?, ?, ?, ?)`,
        args: [m.id, player.id, slot.team, slot.position],
      });
    }
    await db.batch(links, 'write');
    linked++;
  }
  return linked;
}

export type ProfileMatch = {
  match_id: number;
  created_at: string;
  team: number;
  team1_player1: string;
  team1_player2: string;
  team2_player1: string;
  team2_player2: string;
  team1_sets: number;
  team2_sets: number;
  result: 'win' | 'draw' | 'loss';
  partner: { user_id: number; username: string } | null;
};

export type PartnerStats = {
  user_id: number;
  username: string;
  matches_played: number;
  wins: number;
  draws: number;
  losses: number;
  win_percentage: number;
};

export type PlayerProfile = {
  player: { id: number; username: string; is_guest: boolean };
  stats: LeaderboardEntry;
  recent_matches: ProfileMatch[];
  most_frequent_partner: PartnerStats | null;
  partners: PartnerStats[];
};

export const PROFILE_RECENT_MATCHES = 10;

/**
 * Parse a player id from a URL segment: a whole number, optionally negative,
 * without leading zeros, `+` or decimals. Returns null when it is malformed.
 */
export function parsePlayerId(raw: string): number | null {
  if (!/^-?[1-9]\d*$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}

function resultFor(forSets: number, againstSets: number): 'win' | 'draw' | 'loss' {
  if (forSets > againstSets) return 'win';
  if (forSets < againstSets) return 'loss';
  return 'draw';
}

/**
 * One player's record, recent matches and per-partner results, or null when
 * no user has this id. Only users (positive ids) have profiles: the synthetic
 * negative ids of legacy name-only players change when the set of legacy
 * names changes, so they return null too.
 *
 * The record is the player's own leaderboard entry, so the two always agree;
 * a player with no matches gets an all-zero entry. Matches and partners come
 * from match_players links, the same matches the leaderboard counts for a
 * user. Never selects email or password.
 */
export async function getPlayerProfile(db: Client, userId: number): Promise<PlayerProfile | null> {
  if (!Number.isSafeInteger(userId) || userId <= 0) return null;

  const { rows: users } = await db.execute({
    sql: `SELECT id, username, COALESCE(is_guest, 0) as is_guest FROM users WHERE id = ?`,
    args: [userId],
  });
  if (users.length === 0) return null;
  const player = {
    id: Number(users[0].id),
    username: String(users[0].username),
    is_guest: Number(users[0].is_guest) === 1,
  };

  const leaderboard = await computeLeaderboard(db);
  const stats: LeaderboardEntry = leaderboard.find((e) => e.user_id === player.id) ?? {
    user_id: player.id,
    player_name: player.username,
    matches_played: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    sets_for: 0,
    sets_against: 0,
    set_difference: 0,
    win_percentage: 0,
    points: 0,
  };

  // Every linked match of the player, newest first, with the teammate's link
  // when there is one (a backfilled match with a repeated name has none).
  const { rows } = await db.execute({
    sql: `SELECT m.id as match_id, m.created_at, me.team,
                 m.team1_player1, m.team1_player2, m.team2_player1, m.team2_player2,
                 m.team1_sets, m.team2_sets,
                 p.id as partner_id, p.username as partner_name
          FROM match_players me
          JOIN matches m ON m.id = me.match_id
          LEFT JOIN match_players mp
            ON mp.match_id = me.match_id AND mp.team = me.team AND mp.user_id != me.user_id
          LEFT JOIN users p ON p.id = mp.user_id
          WHERE me.user_id = ?
          ORDER BY m.created_at DESC, m.id DESC`,
    args: [player.id],
  });

  const matches: ProfileMatch[] = rows.map((r) => {
    const team = Number(r.team);
    const t1 = Number(r.team1_sets);
    const t2 = Number(r.team2_sets);
    return {
      match_id: Number(r.match_id),
      created_at: String(r.created_at),
      team,
      team1_player1: String(r.team1_player1),
      team1_player2: String(r.team1_player2),
      team2_player1: String(r.team2_player1),
      team2_player2: String(r.team2_player2),
      team1_sets: t1,
      team2_sets: t2,
      result: team === 1 ? resultFor(t1, t2) : resultFor(t2, t1),
      partner:
        r.partner_id === null
          ? null
          : { user_id: Number(r.partner_id), username: String(r.partner_name) },
    };
  });

  const byPartner = new Map<number, PartnerStats>();
  for (const m of matches) {
    if (!m.partner) continue;
    let p = byPartner.get(m.partner.user_id);
    if (!p) {
      p = {
        user_id: m.partner.user_id,
        username: m.partner.username,
        matches_played: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        win_percentage: 0,
      };
      byPartner.set(p.user_id, p);
    }
    p.matches_played++;
    if (m.result === 'win') p.wins++;
    else if (m.result === 'loss') p.losses++;
    else p.draws++;
  }
  // Most matches together first; ties go to more wins, then name.
  const partners = [...byPartner.values()]
    .map((p) => ({ ...p, win_percentage: (p.wins / p.matches_played) * 100 }))
    .sort(
      (a, b) =>
        b.matches_played - a.matches_played ||
        b.wins - a.wins ||
        a.username.localeCompare(b.username)
    );

  return {
    player,
    stats,
    recent_matches: matches.slice(0, PROFILE_RECENT_MATCHES),
    most_frequent_partner: partners[0] ?? null,
    partners,
  };
}
