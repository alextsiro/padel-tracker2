import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  NAME_LENGTH_HINT,
  NAME_MAX_LENGTH,
  NAME_MIN_LENGTH,
  graphemeCount,
  legacyNameKey,
  nameLengthError,
  newPlayerOption,
  normalizeUsername,
  visibleName,
} from '../../lib/name-length';
import * as players from '../../lib/players';

describe('name length rule (client-safe module)', () => {
  it('states the 2 to 40 character rule', () => {
    expect(NAME_MIN_LENGTH).toBe(2);
    expect(NAME_MAX_LENGTH).toBe(40);
    expect(NAME_LENGTH_HINT).toBe('2\u201340 characters');
  });

  it('counts visible graphemes, like the server', () => {
    expect(nameLengthError('\u674E\u660E', 'Player name')).toBeNull(); // 李明
    expect(nameLengthError('\u{1F600}', 'Player name')).toBe(
      'Player name must be at least 2 characters'
    ); // 😀 is two UTF-16 code units but one character
    expect(nameLengthError('\u2800\u2800', 'Player name')).toBe(
      'Player name must be at least 2 characters'
    ); // U+2800 U+2800, braille blanks
    expect(nameLengthError('x'.repeat(40), 'Username')).toBeNull();
    expect(nameLengthError('x'.repeat(41), 'Username')).toBe('Username must be at most 40 characters');
    expect(nameLengthError(`A${'\u0301'.repeat(399)}B`, 'Username')).toBe(
      'Username must be at most 40 characters'
    );
    expect(graphemeCount('Zoe\u0308')).toBe(3);
    expect(visibleName('\u200B Ann \u2060 Lee\uFEFF')).toBe('Ann Lee');
    expect(normalizeUsername('  Ann   Lee ')).toBe('Ann Lee');
    expect(legacyNameKey(' \u00C9mile ')).toBe('\u00E9mile');
  });

  it('is the same rule lib/players.ts uses on the server', () => {
    expect(players.nameLengthError).toBe(nameLengthError);
    expect(players.normalizeUsername).toBe(normalizeUsername);
    expect(players.legacyNameKey).toBe(legacyNameKey);
    expect(players.graphemeCount).toBe(graphemeCount);
    expect(players.visibleName).toBe(visibleName);
  });
});

describe('newPlayerOption (player picker)', () => {
  it('offers 李明 as a new player', () => {
    expect(newPlayerOption('\u674E\u660E', [])).toEqual({ create: '\u674E\u660E', error: null });
  });

  it('does not offer 😀 or U+2800 U+2800 (braille blanks), and says why', () => {
    for (const query of ['\u{1F600}', '\u2800\u2800', ' \u2800 \u2800 ', 'A', '\u200B\u200B']) {
      expect(newPlayerOption(query, [])).toEqual({
        create: null,
        error: 'Player name must be at least 2 characters',
      });
    }
  });

  it('does not offer a name over 40 characters', () => {
    expect(newPlayerOption('x'.repeat(41), [])).toEqual({
      create: null,
      error: 'Player name must be at most 40 characters',
    });
  });

  it('offers the normalised name', () => {
    expect(newPlayerOption('  Ann   Lee ', [])).toEqual({ create: 'Ann Lee', error: null });
  });

  it('offers nothing for empty text', () => {
    expect(newPlayerOption('', [])).toEqual({ create: null, error: null });
    expect(newPlayerOption('   ', [])).toEqual({ create: null, error: null });
  });

  it('offers nothing when a listed player has the same name key', () => {
    expect(newPlayerOption('ann  lee', ['Bob', 'Ann Lee'])).toEqual({ create: null, error: null });
    expect(newPlayerOption('\u00E9mile', ['\u00C9mile'])).toEqual({ create: null, error: null });
    expect(newPlayerOption('A', ['a'])).toEqual({ create: null, error: null });
    expect(newPlayerOption('Ann', ['Anna'])).toEqual({ create: 'Ann', error: null });
  });
});

describe('without Intl.Segmenter', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('falls back to counting code points instead of failing to load', async () => {
    vi.stubGlobal('Intl', { ...Intl, Segmenter: undefined });
    vi.resetModules();
    const mod = await import('../../lib/name-length');
    expect(mod.graphemeCount('\u{1F600}\u{1F600}')).toBe(2);
    expect(mod.graphemeCount('Zoe\u0308')).toBe(4);
    expect(mod.nameLengthError('\u{1F600}', 'Player name')).toBe(
      'Player name must be at least 2 characters'
    );
    expect(mod.nameLengthError('\u674E\u660E', 'Player name')).toBeNull();
  });
});
