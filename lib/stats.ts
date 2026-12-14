import type { Client, InStatement, ResultSet } from '@libsql/client';
import {
  guestIdExpression,
  insertGuestStatement,
  legacyNameKey,
  lookupLegacyName,
  normalizeUsername,
  type NewGuest,
  type PlayerLookup,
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
  const orphanMatches = await unlinkedMatches(db);

  // Legacy rows are keyed by legacyNameKey(name): the trimmed, whitespace-
  // collapsed name, lowercased with JavaScript toLowerCase() (Unicode case
  // folding). backfillMatchPlayers() links names by the same key, so the
  // totals are the same before and after a backfill (#72). Two different
  // names never share a row (a character-code sum merged anagrams, #44).
  // A name whose key belongs to a user counts for that user (the lowest id
  // wins, as in the backfill), so a match the backfill leaves unlinked does
  // not split a player into a user row and a legacy row (#80).
  const legacy = new Map<string, Acc>();
  const userByKey = orphanMatches.length > 0 ? await usersByLegacyKey(db) : new Map<string, PlayerRef>();

  for (const m of orphanMatches) {
    const slots = legacySlots(m);
    // A match counts at most once per distinct name key (#61). When a
    // name fills more than one slot, the first slot in the order above wins:
    // team 1 before team 2, so a name on both teams counts for team 1. This is
    // the rule backfillMatchPlayers applies (it walks the slots in the same
    // order and skips a second link for the same player), so the totals are
    // the same before and after a backfill.
    const counted = new Set<string>();
    for (const slot of slots) {
      const key = slot.key;
      if (counted.has(key)) continue;
      counted.add(key);
      const user = userByKey.get(key);
      let s = user ? stats[user.id] : legacy.get(key);
      if (!s && user) {
        s = {
          user_id: user.id,
          player_name: user.username,
          wins: 0,
          losses: 0,
          draws: 0,
          setsFor: 0,
          setsAgainst: 0,
        };
        stats[user.id] = s;
      } else if (!s) {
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
      const forSets = slot.team === 1 ? m.team1_sets : m.team2_sets;
      const againstSets = slot.team === 1 ? m.team2_sets : m.team1_sets;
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

type UnlinkedMatch = {
  id: number;
  created_at: string;
  team1_player1: string;
  team1_player2: string;
  team2_player1: string;
  team2_player2: string;
  team1_sets: number;
  team2_sets: number;
};

/** Legacy matches with no match_players rows, which count by their names. */
async function unlinkedMatches(db: Client): Promise<UnlinkedMatch[]> {
  const { rows } = await db.execute(`
    SELECT m.id, m.created_at, m.team1_player1, m.team1_player2, m.team2_player1, m.team2_player2,
           m.team1_sets, m.team2_sets
    FROM matches m
    WHERE NOT EXISTS (SELECT 1 FROM match_players mp WHERE mp.match_id = m.id)
  `);
  return rows.map((r) => ({
    id: Number(r.id),
    created_at: String(r.created_at),
    team1_player1: String(r.team1_player1),
    team1_player2: String(r.team1_player2),
    team2_player1: String(r.team2_player1),
    team2_player2: String(r.team2_player2),
    team1_sets: Number(r.team1_sets),
    team2_sets: Number(r.team2_sets),
  }));
}

type LegacySlot = { name: string; key: string; team: number };

/**
 * The four name slots of a legacy match in the order the fallback and the
 * backfill walk them: team 1 player 1 and 2, then team 2 player 1 and 2. The
 * teammate of slot i is slot i ^ 1.
 */
function legacySlots(m: UnlinkedMatch): LegacySlot[] {
  return [
    { name: m.team1_player1, team: 1 },
    { name: m.team1_player2, team: 1 },
    { name: m.team2_player1, team: 2 },
    { name: m.team2_player2, team: 2 },
  ].map((slot) => ({ ...slot, key: legacyNameKey(slot.name) }));
}

/**
 * Every user without a guest owner by legacyNameKey(username); when several
 * share a key, the lowest id wins. Legacy matches name players globally, so
 * guests that belong to an account (#155) never take their names.
 */
async function usersByLegacyKey(db: Client): Promise<Map<string, PlayerRef>> {
  const byKey = new Map<string, PlayerRef>();
  const { rows: users } = await db.execute(`SELECT id, username FROM users WHERE guest_owner_id IS NULL ORDER BY id`);
  for (const u of users) {
    const key = legacyNameKey(String(u.username));
    if (!byKey.has(key)) byKey.set(key, { id: Number(u.id), username: String(u.username) });
  }
  return byKey;
}

/**
 * Link existing free-text match rows to users via match_players.
 *
 * Names are matched to users by legacyNameKey() (trim, collapse whitespace,
 * JavaScript toLowerCase()), the key the legacy fallback in
 * computeLeaderboard() groups by, so every spelling with one key links to one
 * user and the totals do not change (#72). The match is done in JavaScript
 * because SQLite LOWER() only folds ASCII. When several users share a key,
 * the oldest (lowest id) wins; a key with no user gets a guest named after
 * its first spelling.
 *
 * Each match is linked whole or not at all (#80). All four slots are resolved
 * first without writing; a name that the player name rules reject (shorter
 * than 2 or longer than 40 characters after trimming) leaves the match
 * unlinked, and it keeps counting through the legacy fallback. A resolved
 * match creates its new guests and writes its links in one write batch, so a
 * database error (for example a concurrent backfill linking the same match)
 * writes nothing for it either. Either way the backfill goes on with the next
 * match. Returns the number of matches linked.
 */
export async function backfillMatchPlayers(db: Client): Promise<number> {
  const { rows: matches } = await db.execute(`
    SELECT id, team1_player1, team1_player2, team2_player1, team2_player2
    FROM matches m
    WHERE NOT EXISTS (SELECT 1 FROM match_players mp WHERE mp.match_id = m.id)
  `);
  if (matches.length === 0) return 0;

  const byKey = await usersByLegacyKey(db);

  let linked = 0;
  for (const m of matches) {
    const slots: { name: string; team: number; position: number }[] = [
      { name: String(m.team1_player1), team: 1, position: 1 },
      { name: String(m.team1_player2), team: 1, position: 2 },
      { name: String(m.team2_player1), team: 2, position: 1 },
      { name: String(m.team2_player2), team: 2, position: 2 },
    ];

    // Resolve every slot before writing anything. A name with no user yet
    // goes through lookupLegacyName(), which checks it with the player name
    // rules and finds an existing user without a guest owner by name or guest
    // email, but creates nothing. New guests get no owner.
    const targets = new Map<string, PlayerLookup>();
    const guestsByEmail = new Map<string, NewGuest>();
    try {
      for (const slot of slots) {
        const key = legacyNameKey(slot.name);
        if (targets.has(key)) continue;
        const known = byKey.get(key);
        let target: PlayerLookup = known ? { player: known } : await lookupLegacyName(db, slot.name);
        if ('guest' in target) {
          // Two names with one guest email (e.g. "Ann-Marie" and "Ann Marie")
          // are one guest, as findOrCreatePlayer() would make them.
          const same = guestsByEmail.get(target.guest.email);
          if (same) target = { guest: same };
          else guestsByEmail.set(target.guest.email, target.guest);
        }
        targets.set(key, target);
      }
    } catch (err) {
      console.warn(`match_players backfill skipped match ${String(m.id)}:`, err);
      continue;
    }

    // Every slot is valid: create the new guests and link the match in one
    // write batch, then read back the guests' ids.
    const guests = [...guestsByEmail.values()];
    const statements: InStatement[] = await Promise.all(guests.map(insertGuestStatement));
    const seen = new Set<string>();
    for (const slot of slots) {
      const target = targets.get(legacyNameKey(slot.name)) as PlayerLookup;
      const identity = 'player' in target ? `user:${target.player.id}` : `guest:${target.guest.email}`;
      if (seen.has(identity)) {
        // Duplicate name in same match — keep text display but skip second link
        continue;
      }
      seen.add(identity);
      const userId =
        'player' in target ? { sql: '?', args: [target.player.id] } : guestIdExpression(target.guest);
      statements.push({
        sql: `INSERT INTO match_players (match_id, user_id, team, position)
              VALUES (?, ${userId.sql}, ?, ?)`,
        args: [m.id, ...userId.args, slot.team, slot.position],
      });
    }
    for (const guest of guests) {
      const id = guestIdExpression(guest);
      statements.push({ sql: `SELECT ${id.sql} AS id`, args: id.args });
    }

    let results: ResultSet[];
    try {
      results = await db.batch(statements, 'write');
    } catch (err) {
      console.warn(`match_players backfill could not link match ${String(m.id)}:`, err);
      continue;
    }

    const guestIds = new Map<NewGuest, PlayerRef>();
    guests.forEach((guest, i) => {
      const row = results[results.length - guests.length + i].rows[0];
      guestIds.set(guest, { id: Number(row.id), username: guest.username });
    });
    for (const [key, target] of targets) {
      if (byKey.has(key)) continue;
      byKey.set(key, 'player' in target ? target.player : (guestIds.get(target.guest) as PlayerRef));
    }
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
 * The unlinked legacy matches that computeLeaderboard() counts for this user,
 * as profile matches. A slot counts for the user that owns its
 * legacyNameKey() (the lowest id per key, see usersByLegacyKey), and only the
 * first slot with a key counts, so the team is the first slot's team.
 */
async function legacyProfileMatches(
  db: Client,
  userId: number,
  leaderboard: LeaderboardEntry[]
): Promise<ProfileMatch[]> {
  const orphanMatches = await unlinkedMatches(db);
  if (orphanMatches.length === 0) return [];
  const userByKey = await usersByLegacyKey(db);
  // Legacy names without a user, by key, with their synthetic leaderboard id.
  // A legacy entry's player_name is a normalised spelling of its key.
  const legacyByKey = new Map<string, { user_id: number; username: string }>();
  for (const e of leaderboard) {
    if (e.user_id < 0) legacyByKey.set(legacyNameKey(e.player_name), { user_id: e.user_id, username: e.player_name });
  }

  const result: ProfileMatch[] = [];
  for (const m of orphanMatches) {
    const slots = legacySlots(m);
    const index = slots.findIndex((slot) => userByKey.get(slot.key)?.id === userId);
    if (index === -1) continue;
    const me = slots[index];
    const mate = slots[index ^ 1];
    let partner: ProfileMatch['partner'] = null;
    if (mate.key !== me.key) {
      const user = userByKey.get(mate.key);
      partner = user ? { user_id: user.id, username: user.username } : (legacyByKey.get(mate.key) ?? null);
    }
    result.push({
      match_id: m.id,
      created_at: m.created_at,
      team: me.team,
      team1_player1: m.team1_player1,
      team1_player2: m.team1_player2,
      team2_player1: m.team2_player1,
      team2_player2: m.team2_player2,
      team1_sets: m.team1_sets,
      team2_sets: m.team2_sets,
      result: me.team === 1 ? resultFor(m.team1_sets, m.team2_sets) : resultFor(m.team2_sets, m.team1_sets),
      partner,
    });
  }
  return result;
}

/**
 * One player's record, recent matches and per-partner results, or null when
 * no user has this id. Only users (positive ids) have profiles: the synthetic
 * negative ids of legacy name-only players change when the set of legacy
 * names changes, so they return null too.
 *
 * The record is the player's own leaderboard entry, so the two always agree;
 * a player with no matches gets an all-zero entry. Matches and partners come
 * from the same matches the leaderboard counts for the user: their
 * match_players links, plus the unlinked legacy matches that the leaderboard
 * fallback counts for them by legacyNameKey() (#86). In such a match the
 * player's team is that of the first slot with their key, as in the
 * fallback, and the partner is the other name on that team: the user that
 * owns its key, else the legacy name with its leaderboard (synthetic,
 * negative) id. Never selects email or password.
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

  const linkedMatches: ProfileMatch[] = rows.map((r) => {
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

  const matches = [...linkedMatches, ...(await legacyProfileMatches(db, player.id, leaderboard))].sort(
    (a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.match_id - a.match_id)
  );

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

/** Players in the watch summary's `top` list. */
export const WATCH_TOP = 10;
/** Players in the watch player list. */
export const WATCH_PLAYERS = 20;
/** Longest name sent to the watch, in Unicode code points. */
export const WATCH_NAME_LENGTH = 20;

/**
 * A name cut to WATCH_NAME_LENGTH code points, the last one replaced by `…`
 * when it was longer. Counting code points (not UTF-16 units or graphemes)
 * bounds the UTF-8 size at 4 bytes per character and never splits a
 * surrogate pair, so the watch responses stay small whatever the names are.
 */
export function watchName(name: string): string {
  const chars = [...name];
  if (chars.length <= WATCH_NAME_LENGTH) return name;
  return `${chars.slice(0, WATCH_NAME_LENGTH - 1).join('')}…`;
}

/**
 * Standard competition ranks ("1224") for a sorted leaderboard: entries
 * level on points, set difference and sets won share a rank, and the next
 * entry's rank skips the shared places. The name, the leaderboard's last
 * sort key, only orders players within a shared rank.
 */
export function leaderboardRanks(entries: LeaderboardEntry[]): number[] {
  const ranks: number[] = [];
  entries.forEach((e, i) => {
    const prev = entries[i - 1];
    const level =
      prev !== undefined &&
      prev.points === e.points &&
      prev.set_difference === e.set_difference &&
      prev.sets_for === e.sets_for;
    ranks.push(level ? ranks[i - 1] : i + 1);
  });
  return ranks;
}

export type WatchSummary = {
  me: {
    /** Null while the player has no matches, so is not on the leaderboard. */
    rank: number | null;
    played: number;
    wins: number;
    draws: number;
    losses: number;
    points: number;
  };
  top: { rank: number; name: string; points: number }[];
};

/**
 * The caller's leaderboard standing and the first WATCH_TOP leaderboard
 * entries, in the few fields the watch shows. Names are shortened with
 * watchName(), which keeps the JSON under 2 KB.
 */
export async function getWatchSummary(db: Client, userId: number): Promise<WatchSummary> {
  const leaderboard = await computeLeaderboard(db);
  const ranks = leaderboardRanks(leaderboard);
  const index = leaderboard.findIndex((e) => e.user_id === userId);
  const mine = index === -1 ? undefined : leaderboard[index];
  return {
    me: {
      rank: mine ? ranks[index] : null,
      played: mine?.matches_played ?? 0,
      wins: mine?.wins ?? 0,
      draws: mine?.draws ?? 0,
      losses: mine?.losses ?? 0,
      points: mine?.points ?? 0,
    },
    top: leaderboard.slice(0, WATCH_TOP).map((e, i) => ({
      rank: ranks[i],
      name: watchName(e.player_name),
      points: e.points,
    })),
  };
}

export type WatchPlayer = { id: number; name: string };

/**
 * Up to WATCH_PLAYERS users the caller is likely to pick on the watch, as
 * `{ id, name }`, the caller excluded. First come the players who shared the
 * most matches with the caller (as partner or opponent), then the rest by the
 * number of matches they played; ties go to the name (case-insensitive),
 * then the id. Users without matches, guests included, fill any remaining
 * places. Guests of other accounts are left out (#155): they are not the
 * caller's to pick. Only matches linked through match_players count; legacy
 * matches the backfill could not link name no user, so cannot be picked by id.
 */
export async function getWatchPlayers(db: Client, userId: number): Promise<WatchPlayer[]> {
  const { rows } = await db.execute({
    sql: `SELECT u.id, u.username,
                 (SELECT COUNT(*)
                  FROM match_players o
                  JOIN match_players me ON me.match_id = o.match_id AND me.user_id = ?
                  WHERE o.user_id = u.id) AS together,
                 (SELECT COUNT(*) FROM match_players mp WHERE mp.user_id = u.id) AS played
          FROM users u
          WHERE u.id != ? AND (u.guest_owner_id IS NULL OR u.guest_owner_id = ?)
          ORDER BY together DESC, played DESC, u.username COLLATE NOCASE, u.id
          LIMIT ?`,
    args: [userId, userId, userId, WATCH_PLAYERS],
  });
  return rows.map((r) => ({ id: Number(r.id), name: watchName(String(r.username)) }));
}
