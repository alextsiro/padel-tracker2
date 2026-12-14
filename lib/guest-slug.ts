import { createHash } from 'crypto';

/**
 * The Latin spelling of letters that Unicode decomposition (NFKD) does not
 * reduce to a-z, one letter at a time (owner decision on #182). Keys are
 * lower case and have their accents already removed, so "ώ" arrives as "ω"
 * and "й" as "и". A letter maps to the empty string when it has no sound of
 * its own (Cyrillic hard and soft signs).
 *
 * Entries must never change or be removed, only be added: a guest's email
 * is permanent once created, and changing an entry (or the folding or hash in
 * guestSlug()) would give names that use it another email, so their guests
 * would then be found by name key only. tests/lib/guest-slug.test.ts pins
 * exact slugs for this reason.
 */
const LATIN: Readonly<Record<string, string>> = {
  // Latin letters without a decomposition.
  æ: 'ae', ð: 'd', đ: 'd', ħ: 'h', ı: 'i', ĸ: 'k', ł: 'l', ŋ: 'n', ø: 'o', œ: 'oe', ß: 'ss', þ: 'th', ŧ: 't',
  // Greek, letter by letter (ELOT 743 style; no digraph rules, so "ου" is "oy").
  α: 'a', β: 'v', γ: 'g', δ: 'd', ε: 'e', ζ: 'z', η: 'i', θ: 'th', ι: 'i', κ: 'k', λ: 'l', μ: 'm',
  ν: 'n', ξ: 'x', ο: 'o', π: 'p', ρ: 'r', σ: 's', ς: 's', τ: 't', υ: 'y', φ: 'f', χ: 'ch', ψ: 'ps',
  ω: 'o',
  // Cyrillic (Russian, Ukrainian, Belarusian, Bulgarian, Serbian, Macedonian).
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch',
  ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', і: 'i', є: 'ye', ґ: 'g',
  ђ: 'dj', ј: 'j', љ: 'lj', њ: 'nj', ћ: 'c', џ: 'dz', ѕ: 'dz',
};

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const LETTER_DIGIT_OR_SYMBOL = /[\p{L}\p{N}\p{S}]/u;

/**
 * The name in lower case with accents and other combining marks removed
 * (NFKD), as an array of code points, so "É" becomes "e" and "ώ" becomes "ω".
 * It is lower-cased again after NFKD because compatibility forms can fold to
 * upper-case letters ("ℌ" to "H", math bold "𝐍" to "N").
 */
function foldedChars(name: string): string[] {
  return Array.from(name.toLowerCase().normalize('NFKD').toLowerCase().replace(/\p{M}+/gu, ''));
}

/** Turn every run of non-alphanumeric characters into one hyphen and trim them. */
function hyphenate(text: string, keep: RegExp): string {
  return Array.from(text, (ch) => (keep.test(ch) ? ch : '-'))
    .join('')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * The slug of a guest's synthetic email (#62, #182): only a-z, 0-9 and
 * single hyphens.
 *
 * The name is lower-cased, accents are removed (so "Émile" and "Emile" are
 * one guest), Greek and Cyrillic letters are transliterated letter by letter
 * with the table above (so "Νίκος" is `nikos` and "Γιώργος" is `giorgos`),
 * and every run of other characters becomes one hyphen (so "Ann Lee" and
 * "Ann-Lee" are one guest).
 *
 * A name that still contains a letter or digit the table does not know (for
 * example Chinese, Arabic or Hebrew), or that has no letter or digit at all
 * (only emoji or punctuation), must not fall back to one shared slug, which
 * would merge different people. Such a name gets the Latin part it has (if
 * any) followed by `x` and the first 12 hex digits of the SHA-256 of the
 * folded name, so the slug is still deterministic (the same name finds the
 * same guest again) and case, spacing and punctuation still do not matter.
 */
export function guestSlug(name: string): string {
  const chars = foldedChars(name);
  let latin = '';
  let unknown = false;
  for (const ch of chars) {
    if (/[a-z0-9]/.test(ch)) latin += ch;
    else if (ch in LATIN) latin += LATIN[ch];
    else {
      if (LETTER_OR_DIGIT.test(ch)) unknown = true;
      latin += '-';
    }
  }
  const slug = hyphenate(latin, /[a-z0-9]/);
  if (slug && !unknown) return slug;

  const folded = chars.map((ch) => (ch in LATIN ? LATIN[ch] : ch)).join('');
  const canonical = hyphenate(folded, LETTER_DIGIT_OR_SYMBOL) || name.toLowerCase();
  const hash = createHash('sha256').update(canonical).digest('hex').slice(0, 12);
  return slug ? `${slug}-x${hash}` : `x${hash}`;
}

/**
 * The slug of guests created before #182: the lower-cased name with every run
 * of characters other than a-z and 0-9 turned into one hyphen, `player` when
 * nothing was left. Only used to find those guests again; new guests always
 * get guestSlug().
 */
export function legacyGuestSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'player'
  );
}
