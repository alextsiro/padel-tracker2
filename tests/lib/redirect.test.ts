import { describe, expect, it } from 'vitest';
import { loginUrl, safeNextPath, withNext } from '@/lib/redirect';

describe('safeNextPath', () => {
  it.each([
    ['/', '/'],
    ['/dashboard', '/dashboard'],
    ['/players/3', '/players/3'],
    ['/matches?page=2', '/matches?page=2'],
    ['/matches?page=2#top', '/matches?page=2#top'],
    ['/players/%2F%2Fevil.example', '/players/%2F%2Fevil.example'],
    ['/a/./b/../c', '/a/c'],
  ])('accepts the same-origin path %j', (value, expected) => {
    expect(safeNextPath(value)).toBe(expected);
  });

  it.each([undefined, null, 3, true, {}, ['/dashboard'], ''])('rejects the non-path value %j', value => {
    expect(safeNextPath(value)).toBeNull();
  });

  it.each([
    'https://evil.example',
    'http://evil.example/players/3',
    '//evil.example',
    '//evil.example/players/3',
    '///evil.example',
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    'data:text/html,hi',
    'evil.example',
    'dashboard',
    './dashboard',
    '../dashboard',
    '?next=/x',
    '#top',
  ])('rejects %j, which is not a single-slash relative path', value => {
    expect(safeNextPath(value)).toBeNull();
  });

  it.each([
    '/\\evil.example',
    '/\\/evil.example',
    '\\\\evil.example',
    '/players\\3',
  ])('rejects %j, which contains a backslash', value => {
    expect(safeNextPath(value)).toBeNull();
  });

  it.each([
    '/\t/evil.example',
    '/\n/evil.example',
    '/\r/evil.example',
    '/\u0000/evil.example',
    '/\u007f',
    '/\u0085',
    '/\u2028',
    '/ /evil.example',
    '/players/3 ',
  ])('rejects %j, which contains a control or whitespace character', value => {
    expect(safeNextPath(value)).toBeNull();
  });

  it('rejects a path that normalises to a protocol-relative URL', () => {
    expect(safeNextPath('/..//evil.example')).toBeNull();
    expect(safeNextPath('/.//evil.example')).toBeNull();
  });

  it.each([
    '/login',
    '/login/',
    '/login?next=%2Fplayers%2F3',
    '/login#top',
    '/register',
    '/register//',
    '/register?next=%2Fdashboard',
    '/./login',
    '/x/../register',
  ])('rejects %j, which is the login or register page itself', value => {
    expect(safeNextPath(value)).toBeNull();
  });

  it.each(['/login-help', '/logins', '/registered', '/players/login', '/login/extra'])(
    'accepts %j, which only looks like an auth page',
    value => {
      expect(safeNextPath(value)).toBe(value);
    },
  );

  it('accepts a path of 2048 characters and rejects a longer one', () => {
    const max = `/${'a'.repeat(2047)}`;
    expect(safeNextPath(max)).toBe(max);
    expect(safeNextPath(`${max}a`)).toBeNull();
  });
});

describe('withNext', () => {
  it('appends a safe next as an encoded query parameter', () => {
    expect(withNext('/register', '/players/3')).toBe('/register?next=%2Fplayers%2F3');
    expect(withNext('/register', '/matches?page=2&x=1')).toBe('/register?next=%2Fmatches%3Fpage%3D2%26x%3D1');
  });

  it('returns the path unchanged when next is missing or unsafe', () => {
    expect(withNext('/register', null)).toBe('/register');
    expect(withNext('/register', '//evil.example')).toBe('/register');
  });
});

describe('loginUrl', () => {
  it('builds a login URL whose next reads back to the requested page', () => {
    const url = loginUrl('/players/3');
    expect(url).toBe('/login?next=%2Fplayers%2F3');
    const next = new URL(url, 'http://localhost').searchParams.get('next');
    expect(safeNextPath(next)).toBe('/players/3');
  });

  it('keeps the match history page number in next', () => {
    expect(loginUrl('/matches')).toBe('/login?next=%2Fmatches');
    const url = loginUrl('/matches?page=2');
    expect(url).toBe('/login?next=%2Fmatches%3Fpage%3D2');
    expect(safeNextPath(new URL(url, 'http://localhost').searchParams.get('next'))).toBe('/matches?page=2');
  });

  it('ignores a next that points at the login or register page', () => {
    expect(loginUrl('/login')).toBe('/login');
    expect(loginUrl('/register?next=%2Fplayers%2F3')).toBe('/login');
  });

  it('falls back to the plain login page for an unsafe next', () => {
    expect(loginUrl('https://evil.example')).toBe('/login');
  });
});
