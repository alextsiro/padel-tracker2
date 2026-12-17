import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Client } from '@libsql/client';
import { freshDb } from '../helpers';
import { legacyNameKey } from '@/lib/players';
import {
  LIVE_MATCH_LIST_LIMIT,
  LIVE_MATCH_STALE_MS,
  MAX_LIVE_MATCH_KEY_LENGTH,
  deleteLiveMatch,
  deleteLiveMatchStatement,
  deleteStaleLiveMatches,
  getLiveMatchForPlayer,
  listLiveMatchesForPlayer,
  upsertLiveMatch,
  upsertLiveMatchUnlessSaved,
  type LiveMatchPlayers,
} from '@/lib/live-matches';

const NOW = 1_800_000_000_000;
const MINUTE = 60 * 1000;
const STATE = { points: ['15', '0'], games: [1, 0], sets: [0, 0], server: 1, tieBreak: false, finished: false };

let db: Client;
let alex: number;
let bob: number;
let cara: number;
let dana: number;
let eve: number;

async function addUser(name: string): Promise<number> {
  const res = await db.execute({
    sql: `INSERT INTO users (username, username_key, email, password) VALUES (?, ?, ?, 'hash')`,
    args: [name, legacyNameKey(name), `${name.toLowerCase()}@test.com`],
  });
  return Number(res.lastInsertRowid);
}

async function count(): Promise<number> {
  const { rows } = await db.execute(`SELECT COUNT(*) AS n FROM live_matches`);
  return Number(rows[0].n);
}

/** Alex scores with Bob against Cara and the guest "Guest Zed". */
function alexPlayers(): LiveMatchPlayers {
  return { partner: { userId: bob }, opponent1: { userId: cara }, opponent2: { guestName: 'Guest Zed' } };
}

beforeAll(async () => {
  db = await freshDb();
  alex = await addUser('Alex');
  bob = await addUser('Bob');
  cara = await addUser('Cara');
  dana = await addUser('Dana');
  eve = await addUser('Eve');
});

beforeEach(async () => {
  await db.execute(`DELETE FROM live_matches`);
});

describe('constants', () => {
  it('exports the stale limit (30 minutes), the key length and the list limit', () => {
    expect(LIVE_MATCH_STALE_MS).toBe(30 * MINUTE);
    expect(MAX_LIVE_MATCH_KEY_LENGTH).toBe(64);
    expect(LIVE_MATCH_LIST_LIMIT).toBe(3);
  });
});

describe('upsertLiveMatch', () => {
  it('creates a row, then updates the same row for the same scorer and key', async () => {
    const id = await upsertLiveMatch(db, { scorerId: alex, clientKey: 'k1', players: alexPlayers(), state: STATE }, NOW);
    expect(id).toBeGreaterThan(0);

    const changed: LiveMatchPlayers = {
      partner: { userId: dana },
      opponent1: { guestName: 'Guest Y' },
      opponent2: { userId: cara },
    };
    const next = { ...STATE, points: ['30', '0'] };
    expect(
      await upsertLiveMatch(db, { scorerId: alex, clientKey: 'k1', players: changed, state: next }, NOW + MINUTE)
    ).toBe(id);
    expect(await count()).toBe(1);

    const { rows } = await db.execute(`SELECT * FROM live_matches`);
    expect({ ...rows[0] }).toEqual({
      id,
      scorer_id: alex,
      client_key: 'k1',
      partner_id: dana,
      partner_name: null,
      opponent1_id: null,
      opponent1_name: 'Guest Y',
      opponent2_id: cara,
      opponent2_name: null,
      state: JSON.stringify(next),
      created_at: NOW,
      updated_at: NOW + MINUTE,
    });
  });

  it('gives a second scorer with the same key its own row', async () => {
    const a = await upsertLiveMatch(db, { scorerId: alex, clientKey: 'same', players: alexPlayers(), state: STATE }, NOW);
    const b = await upsertLiveMatch(
      db,
      {
        scorerId: bob,
        clientKey: 'same',
        players: { partner: { userId: alex }, opponent1: { userId: cara }, opponent2: { userId: dana } },
        state: STATE,
      },
      NOW
    );
    expect(b).not.toBe(a);
    expect(await count()).toBe(2);
  });

  it('stores a missing state as JSON null and uses the current time by default', async () => {
    const before = Date.now();
    await upsertLiveMatch(db, { scorerId: alex, clientKey: 'k', players: alexPlayers(), state: undefined });
    const { rows } = await db.execute(`SELECT state, created_at, updated_at FROM live_matches`);
    expect(rows[0].state).toBe('null');
    expect(Number(rows[0].created_at)).toBeGreaterThanOrEqual(before);
    expect(rows[0].updated_at).toBe(rows[0].created_at);
  });

  it.each([
    ['empty', ''],
    ['too long', 'x'.repeat(65)],
  ])('refuses a key that is %s', async (_label, key) => {
    await expect(
      upsertLiveMatch(db, { scorerId: alex, clientKey: key, players: alexPlayers(), state: STATE }, NOW)
    ).rejects.toThrow(RangeError);
    expect(await count()).toBe(0);
  });

  it('accepts a key of exactly 64 characters', async () => {
    await upsertLiveMatch(db, { scorerId: alex, clientKey: 'x'.repeat(64), players: alexPlayers(), state: STATE }, NOW);
    expect(await count()).toBe(1);
  });

  it.each([
    ['a zero user id', { userId: 0 }],
    ['a fractional user id', { userId: 1.5 }],
    ['an empty guest name', { guestName: '' }],
  ])('refuses a slot with %s', async (_label, slot) => {
    await expect(
      upsertLiveMatch(
        db,
        { scorerId: alex, clientKey: 'k', players: { ...alexPlayers(), opponent2: slot }, state: STATE },
        NOW
      )
    ).rejects.toThrow(TypeError);
    expect(await count()).toBe(0);
  });
});

describe('deleteLiveMatch', () => {
  it('deletes only the row of that scorer and key, and is idempotent', async () => {
    await upsertLiveMatch(db, { scorerId: alex, clientKey: 'k', players: alexPlayers(), state: STATE }, NOW);
    await upsertLiveMatch(db, { scorerId: alex, clientKey: 'other', players: alexPlayers(), state: STATE }, NOW);
    const bobsId = await upsertLiveMatch(
      db,
      {
        scorerId: bob,
        clientKey: 'k',
        players: { partner: { userId: alex }, opponent1: { userId: cara }, opponent2: { userId: dana } },
        state: STATE,
      },
      NOW
    );

    expect(await deleteLiveMatch(db, alex, 'k')).toBe(true);
    expect(await deleteLiveMatch(db, alex, 'k')).toBe(false);
    const { rows } = await db.execute(`SELECT id, client_key FROM live_matches ORDER BY id`);
    expect(rows.map((r) => r.client_key)).toEqual(['other', 'k']);
    expect(Number(rows[1].id)).toBe(bobsId);
  });

  it('offers the delete as a statement for a write batch', async () => {
    await upsertLiveMatch(db, { scorerId: alex, clientKey: 'k', players: alexPlayers(), state: STATE }, NOW);
    await db.batch([deleteLiveMatchStatement(alex, 'k')], 'write');
    expect(await count()).toBe(0);
  });
});

describe('listLiveMatchesForPlayer', () => {
  it('lists fresh matches where the user is partner or opponent, newest first, never the scorer own or a guest slot', async () => {
    // Alex scores with Bob against Cara and a guest.
    const alexMatch = await upsertLiveMatch(
      db,
      { scorerId: alex, clientKey: 'a', players: alexPlayers(), state: STATE },
      NOW - 2 * MINUTE
    );
    // Dana scores with a guest named "Bob" against Alex and Bob (opponent 2).
    const danaMatch = await upsertLiveMatch(
      db,
      {
        scorerId: dana,
        clientKey: 'd',
        players: { partner: { guestName: 'Cara' }, opponent1: { userId: alex }, opponent2: { userId: bob } },
        state: STATE,
      },
      NOW - MINUTE
    );
    // A stale match with Bob as partner.
    await upsertLiveMatch(
      db,
      {
        scorerId: eve,
        clientKey: 'e',
        players: { partner: { userId: bob }, opponent1: { userId: cara }, opponent2: { userId: dana } },
        state: STATE,
      },
      NOW - LIVE_MATCH_STALE_MS - 1
    );

    expect(await listLiveMatchesForPlayer(db, bob, NOW)).toEqual([
      { id: danaMatch, scorerId: dana, scorerName: 'Dana', updatedAt: NOW - MINUTE },
      { id: alexMatch, scorerId: alex, scorerName: 'Alex', updatedAt: NOW - 2 * MINUTE },
    ]);
    // Alex sees Dana's match (opponent 1), not the one Alex scores.
    expect((await listLiveMatchesForPlayer(db, alex, NOW)).map((m) => m.id)).toEqual([danaMatch]);
    // Cara is an opponent in Alex's match; the guest slot named "Cara" in
    // Dana's match is not her.
    expect((await listLiveMatchesForPlayer(db, cara, NOW)).map((m) => m.id)).toEqual([alexMatch]);
    // Dana only scores a fresh match and is in Eve's stale one.
    expect(await listLiveMatchesForPlayer(db, dana, NOW)).toEqual([]);
    // Eve is in no match but her own stale one.
    expect(await listLiveMatchesForPlayer(db, eve, NOW)).toEqual([]);
  });

  it('keeps a match exactly at the stale limit and drops it a millisecond later', async () => {
    await upsertLiveMatch(db, { scorerId: alex, clientKey: 'k', players: alexPlayers(), state: STATE }, NOW);
    expect(await listLiveMatchesForPlayer(db, bob, NOW + LIVE_MATCH_STALE_MS)).toHaveLength(1);
    expect(await listLiveMatchesForPlayer(db, bob, NOW + LIVE_MATCH_STALE_MS + 1)).toEqual([]);
  });

  it('returns at most the limit, newest first with ties broken by id', async () => {
    const ids: number[] = [];
    for (const key of ['1', '2', '3', '4']) {
      ids.push(await upsertLiveMatch(db, { scorerId: alex, clientKey: key, players: alexPlayers(), state: STATE }, NOW));
    }
    expect((await listLiveMatchesForPlayer(db, bob, NOW)).map((m) => m.id)).toEqual([ids[3], ids[2], ids[1]]);
    expect((await listLiveMatchesForPlayer(db, bob, NOW, 10)).map((m) => m.id)).toEqual([...ids].reverse());
  });

  it('uses the current time by default', async () => {
    await upsertLiveMatch(db, { scorerId: alex, clientKey: 'k', players: alexPlayers(), state: STATE });
    expect(await listLiveMatchesForPlayer(db, bob)).toHaveLength(1);
  });
});

describe('getLiveMatchForPlayer', () => {
  let id: number;

  beforeEach(async () => {
    id = await upsertLiveMatch(db, { scorerId: alex, clientKey: 'k', players: alexPlayers(), state: STATE }, NOW - MINUTE);
    await upsertLiveMatch(db, { scorerId: alex, clientKey: 'k', players: alexPlayers(), state: STATE }, NOW);
  });

  it('returns the match for the partner as team 1, with names and state', async () => {
    expect(await getLiveMatchForPlayer(db, id, bob, NOW)).toEqual({
      id,
      myTeam: 1,
      scorer: { userId: alex, name: 'Alex' },
      partner: { userId: bob, name: 'Bob' },
      opponent1: { userId: cara, name: 'Cara' },
      opponent2: { userId: null, name: 'Guest Zed' },
      names: [
        ['Alex', 'Bob'],
        ['Cara', 'Guest Zed'],
      ],
      state: STATE,
      createdAt: NOW - MINUTE,
      updatedAt: NOW,
    });
  });

  it('returns the match for an opponent as team 2', async () => {
    const view = await getLiveMatchForPlayer(db, id, cara, NOW);
    expect(view?.myTeam).toBe(2);
  });

  it('finds an opponent in the second opponent slot', async () => {
    await upsertLiveMatch(
      db,
      {
        scorerId: alex,
        clientKey: 'k',
        players: { partner: { guestName: 'G' }, opponent1: { guestName: 'H' }, opponent2: { userId: dana } },
        state: STATE,
      },
      NOW
    );
    const view = await getLiveMatchForPlayer(db, id, dana, NOW);
    expect(view?.myTeam).toBe(2);
    expect(view?.names).toEqual([
      ['Alex', 'G'],
      ['H', 'Dana'],
    ]);
  });

  it('returns null for the scorer, a stranger, a missing id and a stale match', async () => {
    expect(await getLiveMatchForPlayer(db, id, alex, NOW)).toBeNull();
    expect(await getLiveMatchForPlayer(db, id, eve, NOW)).toBeNull();
    expect(await getLiveMatchForPlayer(db, id + 1000, bob, NOW)).toBeNull();
    expect(await getLiveMatchForPlayer(db, id, bob, NOW + LIVE_MATCH_STALE_MS + 1)).toBeNull();
    expect(await getLiveMatchForPlayer(db, id, bob, NOW + LIVE_MATCH_STALE_MS)).not.toBeNull();
  });

  it('returns null once the match has ended', async () => {
    await deleteLiveMatch(db, alex, 'k');
    expect(await getLiveMatchForPlayer(db, id, bob, NOW)).toBeNull();
  });

  it('uses the current time by default', async () => {
    const fresh = await upsertLiveMatch(db, { scorerId: alex, clientKey: 'now', players: alexPlayers(), state: STATE });
    expect(await getLiveMatchForPlayer(db, fresh, bob)).not.toBeNull();
    const stale = await upsertLiveMatch(
      db,
      { scorerId: alex, clientKey: 'stale', players: alexPlayers(), state: STATE },
      Date.now() - LIVE_MATCH_STALE_MS - MINUTE
    );
    expect(await getLiveMatchForPlayer(db, stale, bob)).toBeNull();
  });
});

describe('deleteStaleLiveMatches', () => {
  /** Alex's match with key `key`, last updated at `at`. */
  function save(key: string, at?: number, scorerId = alex) {
    return upsertLiveMatch(db, { scorerId, clientKey: key, players: alexPlayers(), state: STATE }, at);
  }

  it('removes only rows not updated for longer than the stale limit', async () => {
    await save('old', NOW - LIVE_MATCH_STALE_MS - 1);
    await save('edge', NOW - LIVE_MATCH_STALE_MS);
    await save('new', NOW, dana);
    // An old match that was updated recently is fresh.
    await save('kept', NOW - 2 * LIVE_MATCH_STALE_MS, eve);
    await save('kept', NOW - MINUTE, eve);

    expect(await deleteStaleLiveMatches(db, NOW)).toBe(1);
    const { rows } = await db.execute(`SELECT client_key FROM live_matches ORDER BY id`);
    expect(rows.map((r) => r.client_key)).toEqual(['edge', 'new', 'kept']);
    expect(await deleteStaleLiveMatches(db, NOW)).toBe(0);
  });

  it('uses the current time by default', async () => {
    await save('old', Date.now() - LIVE_MATCH_STALE_MS - MINUTE);
    await save('new');
    expect(await deleteStaleLiveMatches(db)).toBe(1);
    expect(await count()).toBe(1);
  });
});

describe('upsertLiveMatchUnlessSaved', () => {
  async function saveMatch(createdBy: number, key: string) {
    await db.execute({
      sql: `INSERT INTO matches (team1_player1, team1_player2, team2_player1, team2_player2, team1_sets, team2_sets, created_by, client_id)
            VALUES ('Alex', 'Bob', 'Cara', 'Guest Zed', 2, 0, ?, ?)`,
      args: [createdBy, key],
    });
  }

  it('inserts and then updates like upsertLiveMatch while no match with the key is saved', async () => {
    const id = await upsertLiveMatchUnlessSaved(db, { scorerId: alex, clientKey: 'u1', players: alexPlayers(), state: STATE }, NOW);
    expect(id).not.toBeNull();
    const next = { ...STATE, points: ['30', '0'] };
    expect(
      await upsertLiveMatchUnlessSaved(db, { scorerId: alex, clientKey: 'u1', players: alexPlayers(), state: next }, NOW + MINUTE)
    ).toBe(id);
    const { rows } = await db.execute({ sql: 'SELECT state, created_at, updated_at FROM live_matches WHERE id = ?', args: [id] });
    expect(JSON.parse(String(rows[0].state))).toEqual(next);
    expect([Number(rows[0].created_at), Number(rows[0].updated_at)]).toEqual([NOW, NOW + MINUTE]);
  });

  it('writes nothing and returns null once the scorer saved a match with the key', async () => {
    await upsertLiveMatch(db, { scorerId: alex, clientKey: 'u-saved', players: alexPlayers(), state: STATE }, NOW);
    await saveMatch(alex, 'u-saved');
    const next = { ...STATE, points: ['40', '0'] };
    expect(
      await upsertLiveMatchUnlessSaved(db, { scorerId: alex, clientKey: 'u-saved', players: alexPlayers(), state: next }, NOW + MINUTE)
    ).toBeNull();
    // The existing row is not updated either.
    const { rows } = await db.execute({ sql: `SELECT state, updated_at FROM live_matches WHERE client_key = 'u-saved'` });
    expect(rows).toHaveLength(1);
    expect(JSON.parse(String(rows[0].state))).toEqual(STATE);
    expect(Number(rows[0].updated_at)).toBe(NOW);

    expect(
      await upsertLiveMatchUnlessSaved(db, { scorerId: alex, clientKey: 'u-saved-new', players: alexPlayers(), state: STATE }, NOW)
    ).not.toBeNull();
    await saveMatch(alex, 'u-saved-new');
    await deleteLiveMatch(db, alex, 'u-saved-new');
    expect(
      await upsertLiveMatchUnlessSaved(db, { scorerId: alex, clientKey: 'u-saved-new', players: alexPlayers(), state: STATE }, NOW)
    ).toBeNull();
    expect(await count()).toBe(1);
  });

  it('ignores a match another user saved with the same key', async () => {
    await saveMatch(dana, 'u-other');
    expect(
      await upsertLiveMatchUnlessSaved(db, { scorerId: alex, clientKey: 'u-other', players: alexPlayers(), state: STATE }, NOW)
    ).not.toBeNull();
    expect(await count()).toBe(1);
  });

  it('validates the key like upsertLiveMatch', async () => {
    await expect(
      upsertLiveMatchUnlessSaved(db, { scorerId: alex, clientKey: '', players: alexPlayers(), state: STATE }, NOW)
    ).rejects.toThrow(RangeError);
  });
});
