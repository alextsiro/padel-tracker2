import { describe, expect, it } from 'vitest';
import {
  approveFailure,
  cleanLinkCode,
  isCompleteLinkCode,
  linkCodeHint,
  LINK_CODE_ALPHABET,
  LINK_CODE_LENGTH,
  LINK_MESSAGES,
} from '@/lib/link-code';
import { normalizeUserCode, USER_CODE_ALPHABET, USER_CODE_LENGTH } from '@/lib/device-pairing';

describe('link code constants', () => {
  it('match the pairing API', () => {
    expect(LINK_CODE_ALPHABET).toBe(USER_CODE_ALPHABET);
    expect(LINK_CODE_LENGTH).toBe(USER_CODE_LENGTH);
  });
});

describe('cleanLinkCode', () => {
  it('upper-cases the input', () => {
    expect(cleanLinkCode('abc234')).toBe('ABC234');
  });

  it('ignores spaces and dashes', () => {
    expect(cleanLinkCode(' ab-c 2\t3-4 ')).toBe('ABC234');
    expect(cleanLinkCode('ABC-234')).toBe('ABC234');
  });

  it('stops at the code length', () => {
    expect(cleanLinkCode('ABC234XYZ')).toBe('ABC234');
  });

  it('keeps a partial code', () => {
    expect(cleanLinkCode('a-b')).toBe('AB');
    expect(cleanLinkCode('')).toBe('');
  });

  it('agrees with the server normalisation for typed codes', () => {
    for (const typed of ['abc-234', 'AB C2 34', 'xyz789']) {
      expect(cleanLinkCode(typed)).toBe(normalizeUserCode(typed));
    }
  });
});

describe('isCompleteLinkCode', () => {
  it('accepts a full code from the alphabet', () => {
    expect(isCompleteLinkCode('ABC234')).toBe(true);
  });

  it('rejects short codes', () => {
    expect(isCompleteLinkCode('ABC23')).toBe(false);
    expect(isCompleteLinkCode('')).toBe(false);
  });

  it('rejects characters outside the alphabet', () => {
    expect(isCompleteLinkCode('ABC230')).toBe(false);
    expect(isCompleteLinkCode('ABCDEO')).toBe(false);
    expect(isCompleteLinkCode('abc234')).toBe(false);
  });
});

describe('linkCodeHint', () => {
  it('is null for a valid full or partial code', () => {
    expect(linkCodeHint('ABC234')).toBeNull();
    expect(linkCodeHint('AB')).toBeNull();
    expect(linkCodeHint('')).toBeNull();
  });

  it('names characters a code never contains', () => {
    expect(linkCodeHint('ABC230')).toBe(
      '"0" is not used in pairing codes (they never contain 0, O, 1 or I). Check the code on your watch.'
    );
  });

  it('lists each invalid character once, in typed order', () => {
    expect(linkCodeHint('O1OI23')).toBe(
      '"O", "1" and "I" are not used in pairing codes (they never contain 0, O, 1 or I). Check the code on your watch.'
    );
  });

  it('flags other symbols too', () => {
    expect(linkCodeHint('AB#')).not.toBeNull();
  });
});

describe('approveFailure', () => {
  it('sends the visitor to log in on 401', () => {
    expect(approveFailure(401)).toEqual({ kind: 'login' });
  });

  it('maps an unknown or expired code (404)', () => {
    expect(approveFailure(404)).toEqual({ kind: 'error', message: LINK_MESSAGES.notFound });
  });

  it('maps an already used code (409)', () => {
    expect(approveFailure(409)).toEqual({ kind: 'error', message: LINK_MESSAGES.alreadyUsed });
  });

  it('maps invalid input (400)', () => {
    expect(approveFailure(400)).toEqual({ kind: 'error', message: LINK_MESSAGES.invalid });
  });

  it('maps a device session (403)', () => {
    expect(approveFailure(403)).toEqual({ kind: 'error', message: LINK_MESSAGES.deviceSession });
  });

  it('maps rate limiting with Retry-After in seconds and minutes', () => {
    expect(approveFailure(429, '1')).toEqual({ kind: 'error', message: 'Too many attempts. Try again in 1 second.' });
    expect(approveFailure(429, '30')).toEqual({ kind: 'error', message: 'Too many attempts. Try again in 30 seconds.' });
    expect(approveFailure(429, '60')).toEqual({ kind: 'error', message: 'Too many attempts. Try again in 1 minute.' });
    expect(approveFailure(429, '125')).toEqual({ kind: 'error', message: 'Too many attempts. Try again in 3 minutes.' });
  });

  it('maps rate limiting without a usable Retry-After', () => {
    for (const header of [undefined, null, '', 'soon', '0', '-5', '1.5']) {
      expect(approveFailure(429, header)).toEqual({ kind: 'error', message: LINK_MESSAGES.rateLimited });
    }
  });

  it('maps anything else to a generic message', () => {
    expect(approveFailure(500)).toEqual({ kind: 'error', message: LINK_MESSAGES.failed });
    expect(approveFailure(0)).toEqual({ kind: 'error', message: LINK_MESSAGES.failed });
  });
});
