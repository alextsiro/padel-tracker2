/**
 * Name normalisation and the name length rule, shared by the server
 * (lib/players.ts, the API routes) and the browser (PlayerCombobox, the new
 * match page). Keep this module free of server-only imports (database, crypto,
 * bcrypt) so Client Components can import it (#120).
 */

/** Minimum length of a name, in visible user-perceived characters. */
export const NAME_MIN_LENGTH = 2;

/** Maximum length of a name, in visible user-perceived characters. */
export const NAME_MAX_LENGTH = 40;

/** The rule in words, for hints next to name inputs. */
export const NAME_LENGTH_HINT = `${NAME_MIN_LENGTH}–${NAME_MAX_LENGTH} characters`;

export function normalizeUsername(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/**
 * The one key that matches player names everywhere: the name after
 * normalizeUsername() (trimmed, inner whitespace collapsed to one space), then
 * JavaScript toLowerCase(), which folds case for all of Unicode ("Ivy " and
 * "ivy" share a key, and so do "Émile" and "émile"). SQLite LOWER() only folds
 * ASCII, so the key is computed in JavaScript, never SQL.
 *
 * It is stored as users.username_key (migration 002), which must be set on
 * every insert of a user and every rename; live lookups match on that column
 * and pick the lowest id when several users share a key (#81). The legacy
 * fallback in computeLeaderboard() and backfillMatchPlayers() in lib/stats.ts
 * group free-text names with the same key (#72), also lowest id first.
 */
export function legacyNameKey(name: string): string {
  return normalizeUsername(name).toLowerCase();
}

/**
 * Characters that render as nothing: Unicode default-ignorable code points
 * (zero width space U+200B, ZWNJ/ZWJ U+200C/U+200D, word joiner U+2060, BOM
 * U+FEFF, soft hyphen, variation selectors, Hangul fillers, ...) and format
 * characters (general category Cf), except the prepended concatenation marks
 * (U+0600-U+0605, U+06DD, U+070F, U+0890-U+0891, U+08E2, U+110BD, U+110CD),
 * which are Cf but render (#108). JavaScript's \s matches none of them, so
 * normalizeUsername() keeps them.
 *
 * ECMAScript has no \p{Prepended_Concatenation_Mark}, and the `v` flag's set
 * subtraction needs an ES2024 target, so the marks are listed explicitly.
 */
const INVISIBLE_CHARS =
  /(?![\u0600-\u0605\u06DD\u070F\u0890\u0891\u08E2\u{110BD}\u{110CD}])[\p{Default_Ignorable_Code_Point}\p{Cf}]/gu;

/**
 * Characters that take a character cell but show nothing; they do not count
 * towards the minimum length: U+2800 BRAILLE PATTERN BLANK (#108).
 */
const BLANK_OR_INVISIBLE_CHARS = new RegExp(`${INVISIBLE_CHARS.source}|\\u2800`, 'gu');

/**
 * A ceiling on the stored name in UTF-16 code units. The limits count
 * visible graphemes, and a grapheme can carry any number of combining marks
 * or invisible characters, so without it a name had no real length cap.
 * 400 leaves room for 40 of the longest common graphemes (emoji ZWJ
 * sequences of up to about 10 code units).
 */
const MAX_NAME_CODE_UNITS = 400;

type Segmenter = { segment(text: string): Iterable<{ segment: string }> };

/**
 * Intl.Segmenter splits text into grapheme clusters. Node and current
 * browsers have it; a browser without it (Firefox before 125) falls back to
 * code points, which only over-counts combining sequences, so the client never
 * crashes on import and the server stays the authority.
 */
function createSegmenter(): Segmenter | null {
  if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') return null;
  return new Intl.Segmenter(undefined, { granularity: 'grapheme' });
}

const graphemes = createSegmenter();

function graphemeList(text: string): string[] {
  if (!graphemes) return Array.from(text);
  return Array.from(graphemes.segment(text), (s) => s.segment);
}

/** The number of user-perceived characters (grapheme clusters) in `text`. */
export function graphemeCount(text: string): number {
  return graphemeList(text).length;
}

/**
 * The number of visible user-perceived characters in a name: grapheme
 * clusters made only of characters matching `hidden` are dropped, then
 * whitespace is trimmed and collapsed again. A cluster that has a visible
 * character keeps its invisible parts, so an emoji ZWJ sequence or an emoji
 * with a variation selector still counts as one character.
 */
function visibleGraphemeCount(name: string, hidden: RegExp): number {
  const kept = graphemeList(name).filter((g) => g.replace(hidden, '') !== '');
  return graphemeCount(normalizeUsername(kept.join('')));
}

/**
 * The visible part of a normalised name: invisible characters removed, then
 * whitespace trimmed and collapsed again. Only used to measure a name; the
 * stored name and its key keep the characters (#91).
 */
export function visibleName(name: string): string {
  return normalizeUsername(name.replace(INVISIBLE_CHARS, ''));
}

/**
 * The length rule for every name a user can have, player or account: 2 to 40
 * characters after normalizeUsername(). Both limits count user-perceived
 * characters (grapheme clusters, so an emoji or a letter with combining
 * accents is one character) of the visible name (#108). The minimum also
 * ignores blank-looking characters such as U+2800, so a name made only of
 * invisible or blank characters (or with fewer than 2 visible ones) is
 * rejected instead of being stripped (#91). A name longer than 400 UTF-16
 * code units is also too long, whatever it counts as. Returns a user-facing error that
 * starts with `label`, or null when the normalised name is valid.
 */
export function nameLengthError(name: string, label: string): string | null {
  if (visibleGraphemeCount(name, BLANK_OR_INVISIBLE_CHARS) < NAME_MIN_LENGTH) {
    return `${label} must be at least ${NAME_MIN_LENGTH} characters`;
  }
  if (
    name.length > MAX_NAME_CODE_UNITS ||
    visibleGraphemeCount(name, INVISIBLE_CHARS) > NAME_MAX_LENGTH
  ) {
    return `${label} must be at most ${NAME_MAX_LENGTH} characters`;
  }
  return null;
}

/**
 * What the player picker may offer for typed text `query`, given the names
 * already listed as matches: `create` is the normalised name to create as a
 * new player, or null when the text matches a listed name (by
 * legacyNameKey()) or breaks the length rule; `error` is the length error to
 * show, or null. Empty text gives neither.
 */
export function newPlayerOption(
  query: string,
  listedNames: readonly string[]
): { create: string | null; error: string | null } {
  const name = normalizeUsername(query);
  if (!name) return { create: null, error: null };
  const key = legacyNameKey(name);
  if (listedNames.some((n) => legacyNameKey(n) === key)) {
    return { create: null, error: null };
  }
  const error = nameLengthError(name, 'Player name');
  return { create: error ? null : name, error };
}
