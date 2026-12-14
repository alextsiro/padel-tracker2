import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const nav = vi.hoisted(() => ({
  // Returns the search params, or throws a promise to suspend like a
  // static prerender does before the params are known.
  searchParams: (): URLSearchParams => new URLSearchParams(),
}));

vi.mock('next/navigation', () => ({
  useSearchParams: () => nav.searchParams(),
}));

import KeepNextLink from '@/components/KeepNextLink';

// Props requires children, so the text goes through the props type and then
// as createElement's child argument (react/no-children-prop).
function link(href: string, text: string): string {
  const props = { href, className: 'link' } as { href: string; className: string; children: ReactNode };
  return renderToStaticMarkup(createElement(KeepNextLink, props, text));
}

function render(search: string, href = '/register'): string {
  nav.searchParams = () => new URLSearchParams(search);
  return link(href, 'Sign up');
}

describe('KeepNextLink', () => {
  beforeEach(() => {
    nav.searchParams = () => new URLSearchParams();
  });

  it('renders a plain link when the page has no ?next=', () => {
    expect(render('')).toBe('<a class="link" href="/register">Sign up</a>');
  });

  it('carries a safe ?next= path along', () => {
    expect(render('next=/matches/new')).toBe(
      '<a class="link" href="/register?next=%2Fmatches%2Fnew">Sign up</a>',
    );
  });

  it('drops a ?next= that leaves the site', () => {
    expect(render('next=https://evil.example')).toBe('<a class="link" href="/register">Sign up</a>');
    expect(render('next=//evil.example')).toBe('<a class="link" href="/register">Sign up</a>');
  });

  it('renders the plain link while the search params are not known yet', () => {
    nav.searchParams = () => {
      throw new Promise(() => {});
    };
    const html = link('/login', 'Log in');
    expect(html).toContain('<a class="link" href="/login">Log in</a>');
    expect(html).not.toContain('next=');
  });
});
