import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import DashboardGreeting from '@/components/DashboardGreeting';

function render(username: string, greeting = 'Good morning'): string {
  return renderToStaticMarkup(createElement(DashboardGreeting, { greeting, username }));
}

function headingClasses(html: string): string[] {
  const match = html.match(/<h1 class="([^"]*)"/);
  expect(match).not.toBeNull();
  return match![1].split(' ');
}

describe('DashboardGreeting', () => {
  it('shows the greeting and the username', () => {
    const html = render('alex', 'Good evening');
    expect(html).toContain('Good evening, <span class="text-green-400">alex</span>! 🎾');
    expect(html).toContain('make some memories on the court today');
  });

  it('lets a long username break inside the card (#128)', () => {
    const name = 'a'.repeat(40);
    const html = render(name);
    expect(html).toContain(`>${name}</span>`);
    expect(headingClasses(html)).toContain('wrap-anywhere');
  });

  it('keeps the heading size and card padding used before', () => {
    const html = render('alex');
    expect(headingClasses(html)).toEqual(
      expect.arrayContaining(['text-4xl', 'font-bold', 'text-white']),
    );
    expect(html).toMatch(/^<div class="[^"]*\bp-8\b[^"]*">/);
  });

  it('escapes the username', () => {
    const html = render('<b>x</b>');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).not.toContain('<b>x</b>');
  });
});
