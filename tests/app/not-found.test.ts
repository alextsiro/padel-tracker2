import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import NotFound, { metadata } from '@/app/not-found';

// #176: without app/not-found.tsx, unknown URLs and notFound() calls showed
// Next.js's built-in 404, which is white in light mode and has no way back.

const root = join(__dirname, '..', '..');

function render(): string {
  return renderToStaticMarkup(createElement(NotFound));
}

/** Lists files named `name` under `dir`, recursively. */
function findFiles(dir: string, name: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return findFiles(path, name);
    return entry === name ? [path] : [];
  });
}

describe('app/not-found.tsx', () => {
  it('says the page was not found', () => {
    const html = render();
    expect(html).toContain('404');
    expect(html).toMatch(/<h1[^>]*>Page not found<\/h1>/);
  });

  it('links back into the app', () => {
    expect(render()).toMatch(/<a [^>]*href="\/"[^>]*>Back to Padel Tracker<\/a>/);
  });

  it('uses the dark design: light text, no light backgrounds', () => {
    const html = render();
    expect(html).toContain('text-white');
    expect(html).not.toMatch(/\bbg-(white|gray-(50|100|200))\b/);
    expect(html).not.toMatch(/\btext-(black|gray-(700|800|900))\b/);
  });

  it('renders inside the root layout, so it gets the navbar and dark body', () => {
    // A full <html>/<body> document would mean a global-not-found page that
    // skips app/layout.tsx and its `bg-gray-950 text-white` body.
    const html = render();
    expect(html).not.toContain('<html');
    expect(html).not.toContain('<body');
    expect(existsSync(join(root, 'app', 'global-not-found.tsx'))).toBe(false);
  });

  it('is the only not-found page, so nested notFound() calls use it too', () => {
    expect(findFiles(join(root, 'app'), 'not-found.tsx')).toEqual([join(root, 'app', 'not-found.tsx')]);
  });

  it('sets its own page title', () => {
    expect(metadata.title).toBe('Page not found | Padel Tracker');
  });
});
