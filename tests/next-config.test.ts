import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import nextConfig from '../next.config';

const root = join(__dirname, '..');

// The prebuilt Flutter web bundle was dropped (#16): the Next.js app is the
// only web UI, and the repository holds no build output without its source.
describe('Flutter bundle removal', () => {
  it('no longer rewrites /app', () => {
    expect(nextConfig.rewrites).toBeUndefined();
  });

  it('has no bundle or build script left in the repository', () => {
    expect(existsSync(join(root, 'public', 'app'))).toBe(false);
    expect(existsSync(join(root, 'scripts', 'build-flutter-web.sh'))).toBe(false);
  });

  it('has no flutter:build npm script', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(Object.keys(pkg.scripts).filter((name) => /flutter/i.test(name))).toEqual([]);
  });
});
