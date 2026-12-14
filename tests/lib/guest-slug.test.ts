import { beforeAll, describe, expect, it } from 'vitest';
import type { Client } from '@libsql/client';
import { freshDb } from '../helpers';
import { guestSlug, legacyGuestSlug } from '../../lib/guest-slug';
import { findOrCreatePlayer, guestEmailFor, legacyNameKey, lookupLegacyName, lookupPlayer } from '../../lib/players';

// #182: guest slugs use only Latin characters. Non-Latin letters are
// transliterated (owner decision), accents are folded to the base letter, and
// a name that cannot be transliterated gets a deterministic hash slug instead
// of the shared fallback `player`.
describe('guestSlug (#182)', () => {
  it('keeps the #62 rule for ASCII names, the same as the old slug', () => {
    for (const name of ['Ann Lee', 'Ann-Lee', 'ann  lee', 'Ann_Lee', 'Guest 1', 'Ann Lee!']) {
      expect(guestSlug(name)).toBe(legacyGuestSlug(name));
    }
    expect(guestSlug('Ann Lee')).toBe('ann-lee');
    expect(guestSlug('Ann-Lee')).toBe('ann-lee');
  });

  it('transliterates Greek letter by letter, with tonos and final sigma', () => {
    expect(guestSlug('Νίκος')).toBe('nikos');
    expect(guestSlug('ΝΙΚΟΣ')).toBe('nikos');
    expect(guestSlug('νικοσ')).toBe('nikos');
    expect(guestSlug('Γιώργος')).toBe('giorgos');
    expect(guestSlug('Θεοχάρης Ψάλτης')).toBe('theocharis-psaltis');
    expect(guestSlug('Ευθύμιος Ξυλούρης')).toBe('eythymios-xyloyris'); // no digraph rules: ευ is ey, ου is oy
    expect(guestSlug('Ϊάσων Ϋ')).toBe('iason-y');
  });

  it('transliterates Cyrillic', () => {
    expect(guestSlug('Иван Петров')).toBe('ivan-petrov');
    expect(guestSlug('ЖЕНЯ Щукин')).toBe('zhenya-shchukin');
    expect(guestSlug('Юлія Їжак')).toBe('yuliya-izhak');
    expect(guestSlug('Подъём')).toBe('podem');
  });

  it('folds accented and special Latin letters to their base letters', () => {
    expect(guestSlug('Émile')).toBe('emile');
    expect(guestSlug('Çağla')).toBe('cagla');
    expect(guestSlug('Øystein Æsir')).toBe('oystein-aesir');
    expect(guestSlug('Straße Łukasz')).toBe('strasse-lukasz');
    expect(guestSlug('Ｆｕｌｌ')).toBe('full');
  });

  it('gives names it cannot transliterate a deterministic hash slug, never one shared slug', () => {
    const wang = guestSlug('王伟');
    const li = guestSlug('李娜');
    expect(wang).toMatch(/^x[0-9a-f]{12}$/);
    expect(li).toMatch(/^x[0-9a-f]{12}$/);
    expect(wang).not.toBe(li);
    expect(guestSlug('王伟')).toBe(wang);
    // Spacing and punctuation still do not matter.
    expect(guestSlug('王 伟')).toBe(guestSlug('王-伟'));
    // A Latin part is kept, but the unknown letters still tell names apart.
    expect(guestSlug('Ann 王')).toMatch(/^ann-x[0-9a-f]{12}$/);
    expect(guestSlug('Ann 王')).not.toBe(guestSlug('Ann 李'));
    // Names with no letter or digit at all are not merged either.
    expect(guestSlug('!!!')).toMatch(/^x[0-9a-f]{12}$/);
    expect(guestSlug('🎾🎾')).not.toBe(guestSlug('⚽⚽'));
    expect(guestSlug('🎾🎾')).not.toBe(guestSlug('!!!'));
  });

  it('lower-cases compatibility forms that fold to upper-case letters', () => {
    expect(guestSlug('𝐍𝐢𝐤𝐨𝐬')).toBe('nikos'); // math bold
    expect(guestSlug('ℌ🄰')).toBe('ha');
    expect(guestSlug('Ｎίκος')).toBe('nikos'); // fullwidth N
  });

  it('keeps ASCII slugs byte-identical to the old rule', () => {
    let ascii = '';
    for (let c = 0x20; c < 0x7f; c++) ascii += String.fromCharCode(c);
    for (const name of [ascii, 'Guest 1', 'A_b-C d', 'x', 'ZZ top 99', '--Mixed..Case__']) {
      expect(guestSlug(name)).toBe(legacyGuestSlug(name));
    }
  });

  // A guest's email is permanent once created. These exact values pin the
  // transliteration table, the accent folding and the hash: if one of these
  // fails, the change would give existing guests' names another email.
  it('pins exact slugs so existing guest emails never change', () => {
    expect(
      ['Νίκος', 'Γιώργος', 'Θεοχάρης Ψάλτης', 'Ευθύμιος', 'Иван Петров', 'Щукина Юлия', 'Émile', 'Øystein Straße'].map(
        guestSlug
      )
    ).toEqual(['nikos', 'giorgos', 'theocharis-psaltis', 'eythymios', 'ivan-petrov', 'shchukina-yuliya', 'emile', 'oystein-strasse']);
    // SHA-256 of the folded name, first 12 hex digits.
    expect(guestSlug('王伟')).toBe('x0c6e5fe88046');
    expect(guestSlug('李娜')).toBe('x6e9c21fae010');
    expect(guestSlug('!!!')).toBe('xe84c538e7fe2');
    expect(guestSlug('Ann 王')).toBe('ann-x0619ec6ca088');
    expect(guestEmailFor('王伟', 7)).toBe('guest+7+x0c6e5fe88046@players.local');
  });

  it('only ever produces a-z, 0-9 and single inner hyphens', () => {
    for (const name of ['Νίκος', 'Иван', '王伟', '!!!', ' -Ann-- Lee- ', 'Ъ', 'שלום', 'مريم']) {
      expect(guestSlug(name)).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    }
  });
});

describe('guests with non-Latin names (#182)', () => {
  let db: Client;
  let ownerId: number;
  let otherOwnerId: number;

  async function addRow(username: string, email: string, isGuest: 0 | 1, owner: number | null): Promise<number> {
    const res = await db.execute({
      sql: `INSERT INTO users (username, username_key, email, password, is_guest, guest_owner_id)
            VALUES (?, ?, ?, 'hash', ?, ?)`,
      args: [username, legacyNameKey(username), email, isGuest, owner],
    });
    return Number(res.lastInsertRowid);
  }

  beforeAll(async () => {
    db = await freshDb();
    ownerId = await addRow('Owner', 'owner@test.com', 0, null);
    otherOwnerId = await addRow('Other', 'other@test.com', 0, null);
  });

  it('keeps "Νίκος" and "Γιώργος" of one account two guests', async () => {
    const nikos = await findOrCreatePlayer(db, 'Νίκος', ownerId);
    const giorgos = await findOrCreatePlayer(db, 'Γιώργος', ownerId);
    expect(nikos.created).toBe(true);
    expect(giorgos.created).toBe(true);
    expect(giorgos.id).not.toBe(nikos.id);
    const { rows } = await db.execute({
      sql: `SELECT email FROM users WHERE id IN (?, ?) ORDER BY id`,
      args: [nikos.id, giorgos.id],
    });
    expect(rows.map((r) => r.email)).toEqual([
      `guest+${ownerId}+nikos@players.local`,
      `guest+${ownerId}+giorgos@players.local`,
    ]);
  });

  it('keeps "Νίκος" and "ΝΙΚΟΣ" (and "Νικος") one guest', async () => {
    const nikos = await findOrCreatePlayer(db, 'Νίκος', ownerId);
    expect(await findOrCreatePlayer(db, 'ΝΙΚΟΣ', ownerId)).toMatchObject({ id: nikos.id, created: false });
    expect(await findOrCreatePlayer(db, 'Νικος', ownerId)).toMatchObject({ id: nikos.id, created: false });
    expect(await lookupPlayer(db, 'νίκος', ownerId)).toMatchObject({ player: { id: nikos.id } });
  });

  it('still keeps "Ann Lee" and "Ann-Lee" one guest (#62)', async () => {
    const ann = await findOrCreatePlayer(db, 'Ann Lee', ownerId);
    expect(await findOrCreatePlayer(db, 'Ann-Lee', ownerId)).toMatchObject({ id: ann.id, created: false });
  });

  it('makes "Émile" and "Emile" one guest, "Émile" and "Mile" two', async () => {
    const emile = await findOrCreatePlayer(db, 'Émile', ownerId);
    expect(await findOrCreatePlayer(db, 'Emile', ownerId)).toMatchObject({ id: emile.id, created: false });
    const mile = await findOrCreatePlayer(db, 'Mile', ownerId);
    expect(mile.created).toBe(true);
    expect(mile.id).not.toBe(emile.id);
  });

  it('keeps Cyrillic and untransliterable names apart', async () => {
    const ivan = await findOrCreatePlayer(db, 'Иван', ownerId);
    const petr = await findOrCreatePlayer(db, 'Пётр', ownerId);
    const wang = await findOrCreatePlayer(db, '王 伟', ownerId);
    const li = await findOrCreatePlayer(db, '李娜', ownerId);
    expect(new Set([ivan.id, petr.id, wang.id, li.id]).size).toBe(4);
    expect(await findOrCreatePlayer(db, 'ИВАН', ownerId)).toMatchObject({ id: ivan.id, created: false });
    expect(await findOrCreatePlayer(db, '王-伟', ownerId)).toMatchObject({ id: wang.id, created: false });
  });

  it('keeps the same Greek name of two accounts two guests', async () => {
    const mine = await findOrCreatePlayer(db, 'Γιώργος', ownerId);
    const theirs = await findOrCreatePlayer(db, 'Γιώργος', otherOwnerId);
    expect(theirs.created).toBe(true);
    expect(theirs.id).not.toBe(mine.id);
  });

  describe('guests created before #182 (old email slug)', () => {
    let legacyOwner: number;
    let oldNikos: number;
    let oldEmile: number;
    let oldUnowned: number;

    beforeAll(async () => {
      legacyOwner = await addRow('Legacy Owner', 'legacy@test.com', 0, null);
      // The old rule gave every Greek name the slug `player` and "Émile" `mile`.
      oldNikos = await addRow('Νίκος', `guest+${legacyOwner}+player@players.local`, 1, legacyOwner);
      oldEmile = await addRow('Émile', `guest+${legacyOwner}+mile@players.local`, 1, legacyOwner);
      oldUnowned = await addRow('Σοφία', 'guest+player@players.local', 1, null);
    });

    it('still finds an old Greek guest by its name, for its owner', async () => {
      expect(await lookupPlayer(db, 'Νίκος', legacyOwner)).toMatchObject({ player: { id: oldNikos } });
      expect(await findOrCreatePlayer(db, 'ΝΊΚΟΣ', legacyOwner)).toMatchObject({ id: oldNikos, created: false });
      // A punctuation variant has the same new slug, so it finds the old guest by its old email.
      expect(await lookupPlayer(db, 'Νίκος!', legacyOwner)).toMatchObject({ player: { id: oldNikos } });
      expect(await findOrCreatePlayer(db, 'Émile', legacyOwner)).toMatchObject({ id: oldEmile, created: false });
      expect(await lookupLegacyName(db, 'σοφία')).toMatchObject({ player: { id: oldUnowned } });
    });

    it('does not resolve a different Greek name to the old guest', async () => {
      expect(guestEmailFor('Γιώργος', legacyOwner)).toBe(`guest+${legacyOwner}+giorgos@players.local`);
      const giorgos = await findOrCreatePlayer(db, 'Γιώργος', legacyOwner);
      expect(giorgos.created).toBe(true);
      expect(giorgos.id).not.toBe(oldNikos);
      const unowned = await lookupLegacyName(db, 'Ελένη');
      expect(unowned).toEqual({
        guest: { username: 'Ελένη', email: 'guest+eleni@players.local', ownerId: null },
      });
    });

    it('never resolves a name to an old guest whose name builds another slug', async () => {
      // "Player" and "Mile" would match the old emails, but those belong to
      // "Νίκος" and "Émile"; the address is taken, so the name is refused
      // rather than merged with a different person.
      await expect(lookupPlayer(db, 'Player', legacyOwner)).rejects.toThrow(
        'The guest name "Player" is not available; choose another name'
      );
      await expect(lookupPlayer(db, { username: 'Mile' }, legacyOwner)).rejects.toThrow(
        'The guest name "Mile" is not available; choose another name'
      );
      await expect(lookupLegacyName(db, 'player')).rejects.toThrow('is not available');
    });
  });
});
