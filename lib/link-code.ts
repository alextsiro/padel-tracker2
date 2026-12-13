// Helpers for the /link page, where a logged-in user types the pairing code a
// watch shows. Kept free of server imports so the page can use them in the
// browser; the values must match lib/device-pairing.ts (a test checks this).

/** Characters a pairing code can contain (no 0, 1, I or O). */
export const LINK_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/** Length of a pairing code. */
export const LINK_CODE_LENGTH = 6;

/**
 * The code field's value as the user types or pastes it: upper case, without
 * spaces or dashes, and no longer than a code.
 */
export function cleanLinkCode(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase().slice(0, LINK_CODE_LENGTH);
}

/** True when `code` (already cleaned) has the length and characters of a pairing code. */
export function isCompleteLinkCode(code: string): boolean {
  return code.length === LINK_CODE_LENGTH && [...code].every((c) => LINK_CODE_ALPHABET.includes(c));
}

/**
 * A hint for a code that contains characters a pairing code never has (such
 * as 0, O, 1 or I), so the user knows why the code cannot be confirmed.
 * Returns null when every character so far can be part of a code.
 */
export function linkCodeHint(code: string): string | null {
  const invalid = [...new Set([...code].filter((c) => !LINK_CODE_ALPHABET.includes(c)))];
  if (invalid.length === 0) return null;
  const quoted = invalid.map((c) => `"${c}"`);
  const list = quoted.length === 1 ? quoted[0] : `${quoted.slice(0, -1).join(', ')} and ${quoted[quoted.length - 1]}`;
  const verb = quoted.length === 1 ? 'is' : 'are';
  return `${list} ${verb} not used in pairing codes (they never contain 0, O, 1 or I). Check the code on your watch.`;
}

/** What the page does with a failed `POST /api/device/approve`. */
export type ApproveFailure = { kind: 'login' } | { kind: 'error'; message: string };

export const LINK_MESSAGES = {
  invalid: `Enter the ${LINK_CODE_LENGTH}-character code shown on your watch.`,
  notFound: 'Unknown or expired code. Start pairing again on your watch to get a new code.',
  alreadyUsed: 'This code has already been used. Start pairing again on your watch to get a new code.',
  deviceSession: 'Watches can only be linked from the web app.',
  rateLimited: 'Too many attempts. Wait a moment and try again.',
  failed: 'Could not link your watch. Please try again.',
} as const;

/** "1 minute", "30 seconds": how long to wait before trying again. */
function waitText(seconds: number): string {
  if (seconds >= 60) {
    const minutes = Math.ceil(seconds / 60);
    return minutes === 1 ? '1 minute' : `${minutes} minutes`;
  }
  return seconds === 1 ? '1 second' : `${seconds} seconds`;
}

/**
 * Maps the status of a failed approve request (and its Retry-After header, if
 * any) to what the page shows. 401 means the session ended, so the page sends
 * the visitor to log in again.
 */
export function approveFailure(status: number, retryAfter?: string | null): ApproveFailure {
  switch (status) {
    case 400:
      return { kind: 'error', message: LINK_MESSAGES.invalid };
    case 401:
      return { kind: 'login' };
    case 403:
      return { kind: 'error', message: LINK_MESSAGES.deviceSession };
    case 404:
      return { kind: 'error', message: LINK_MESSAGES.notFound };
    case 409:
      return { kind: 'error', message: LINK_MESSAGES.alreadyUsed };
    case 429: {
      const seconds = Number(retryAfter);
      if (retryAfter && Number.isInteger(seconds) && seconds > 0) {
        return { kind: 'error', message: `Too many attempts. Try again in ${waitText(seconds)}.` };
      }
      return { kind: 'error', message: LINK_MESSAGES.rateLimited };
    }
    default:
      return { kind: 'error', message: LINK_MESSAGES.failed };
  }
}
