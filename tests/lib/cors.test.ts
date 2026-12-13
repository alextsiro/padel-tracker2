import { describe, expect, it } from 'vitest';
import {
  CORS_ALLOW_HEADERS,
  CORS_ALLOW_METHODS,
  corsHeaders,
  isOriginAllowed,
  normalizeOrigin,
  parseAllowedOrigins,
} from '../../lib/cors';

describe('normalizeOrigin', () => {
  it('reduces a URL to its origin', () => {
    expect(normalizeOrigin(' https://Example.com/path/ ')).toBe('https://example.com');
    expect(normalizeOrigin('http://localhost:8080')).toBe('http://localhost:8080');
  });

  it('rejects empty, invalid and opaque origins', () => {
    expect(normalizeOrigin('')).toBeNull();
    expect(normalizeOrigin('   ')).toBeNull();
    expect(normalizeOrigin('not a url')).toBeNull();
    expect(normalizeOrigin('null')).toBeNull();
    expect(normalizeOrigin('file:///tmp/x')).toBeNull();
  });
});

describe('parseAllowedOrigins', () => {
  it('returns an empty list when unset or blank', () => {
    expect(parseAllowedOrigins(undefined)).toEqual([]);
    expect(parseAllowedOrigins('')).toEqual([]);
    expect(parseAllowedOrigins(' , ')).toEqual([]);
  });

  it('splits, trims, normalises, de-duplicates and drops invalid entries', () => {
    expect(
      parseAllowedOrigins('https://a.example, http://localhost:5000/ ,bogus,example.com,https://A.example'),
    ).toEqual(['https://a.example', 'http://localhost:5000']);
  });
});

describe('isOriginAllowed', () => {
  const ctx = { allowedOrigins: ['https://app.example'] };

  it('allows a listed origin', () => {
    expect(isOriginAllowed('https://app.example', ctx)).toBe(true);
  });

  it('rejects an unlisted origin', () => {
    expect(isOriginAllowed('https://evil.example', ctx)).toBe(false);
  });

  it('rejects a missing or malformed origin', () => {
    expect(isOriginAllowed(null, ctx)).toBe(false);
    expect(isOriginAllowed(undefined, ctx)).toBe(false);
    expect(isOriginAllowed('null', ctx)).toBe(false);
  });

  it('always allows the request own origin', () => {
    expect(
      isOriginAllowed('http://localhost:3000', { allowedOrigins: [], selfOrigin: 'http://localhost:3000' }),
    ).toBe(true);
  });

  it('matches the own origin exactly, including scheme and port', () => {
    const self = { allowedOrigins: [], selfOrigin: 'https://padel.example' };
    expect(isOriginAllowed('https://padel.example', self)).toBe(true);
    expect(isOriginAllowed('http://padel.example', self)).toBe(false);
    expect(isOriginAllowed('ws://padel.example', self)).toBe(false);
    expect(isOriginAllowed('https://padel.example:8443', self)).toBe(false);
    expect(isOriginAllowed('https://other.example', self)).toBe(false);
  });
});

describe('CORS_ALLOW_HEADERS', () => {
  it('lists Content-Type, Authorization and Idempotency-Key', () => {
    expect(CORS_ALLOW_HEADERS.split(',').map((h) => h.trim())).toEqual([
      'Content-Type',
      'Authorization',
      'Idempotency-Key',
    ]);
  });
});

describe('corsHeaders', () => {
  const ctx = { allowedOrigins: ['https://app.example'] };

  it('echoes an allowed origin with methods, headers and Vary', () => {
    expect(corsHeaders('https://app.example', ctx)).toEqual({
      Vary: 'Origin',
      'Access-Control-Allow-Origin': 'https://app.example',
      'Access-Control-Allow-Methods': CORS_ALLOW_METHODS,
      'Access-Control-Allow-Headers': CORS_ALLOW_HEADERS,
    });
  });

  it('echoes the normalised origin, not the raw header', () => {
    expect(corsHeaders('HTTPS://App.Example', ctx)['Access-Control-Allow-Origin']).toBe(
      'https://app.example',
    );
  });

  it('returns only Vary for a disallowed or missing origin', () => {
    expect(corsHeaders('https://evil.example', ctx)).toEqual({ Vary: 'Origin' });
    expect(corsHeaders(null, ctx)).toEqual({ Vary: 'Origin' });
  });
});
