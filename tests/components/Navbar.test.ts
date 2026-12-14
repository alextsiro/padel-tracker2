// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { byText, click, jsonResponse, mount, press, run, type Mounted } from './dom';

const nav = vi.hoisted(() => ({
  pathname: '/',
  router: { push: vi.fn(), refresh: vi.fn() },
}));

vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => nav.router,
}));

import Navbar from '@/components/Navbar';

let view: Mounted;
const fetchMock = vi.fn<typeof fetch>();

function signedIn(username: string | null): void {
  fetchMock.mockImplementation(async (url) =>
    url === '/api/me'
      ? jsonResponse(200, { user: username ? { username } : null })
      : jsonResponse(200, { ok: true }),
  );
}

async function render(pathname: string): Promise<void> {
  nav.pathname = pathname;
  view = await mount(Navbar, {});
}

function menuButton(): HTMLButtonElement {
  return view.container.querySelector<HTMLButtonElement>('button[aria-controls="mobile-nav-menu"]')!;
}

function menu(): HTMLElement | null {
  return view.container.querySelector('#mobile-nav-menu');
}

function classesOf(el: Element): string[] {
  return el.getAttribute('class')!.split(' ');
}

describe('Navbar', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(async () => {
    await view.unmount();
    fetchMock.mockReset();
    nav.router.push.mockReset();
    nav.router.refresh.mockReset();
    vi.unstubAllGlobals();
  });

  it('shows only the logo until it knows who is logged in', async () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    await render('/');
    expect(fetchMock).toHaveBeenCalledWith('/api/me');
    expect(view.container.querySelector('a[href="/"]')?.textContent).toContain('Padel Tracker');
    expect(view.container.querySelectorAll('a')).toHaveLength(1);
    expect(view.container.querySelector('button')).toBeNull();
  });

  describe('logged out', () => {
    beforeEach(() => signedIn(null));

    it('shows the scoreboard, login and sign-up links', async () => {
      await render('/');
      const hrefs = [...view.container.querySelectorAll('a')].map((a) => a.getAttribute('href'));
      expect(hrefs).toEqual(['/', '/scoreboard', '/login', '/register']);
      expect(byText(view.container, 'a', 'Sign Up')).toBeTruthy();
      expect(menuButton()).toBeNull();
    });

    it('marks the current page and uses narrow padding on phones', async () => {
      await render('/login');
      const login = byText(view.container, 'a', 'Login');
      const scoreboard = byText(view.container, 'a', 'Scoreboard');
      expect(classesOf(login)).toEqual(expect.arrayContaining(['bg-green-600', 'px-2', 'sm:px-3']));
      expect(classesOf(login)).not.toContain('px-3');
      expect(classesOf(scoreboard)).toContain('text-gray-300');
      expect(classesOf(scoreboard)).not.toContain('bg-green-600');
    });
  });

  describe('logged in', () => {
    beforeEach(() => signedIn('alex'));

    it('shows the user links, the username and the menu button', async () => {
      await render('/matches');
      const row = view.container.querySelector('.lg\\:flex')!;
      const links = [...row.querySelectorAll('a')].map((a) => [a.getAttribute('href'), a.textContent]);
      expect(links).toEqual([
        ['/dashboard', 'Dashboard'],
        ['/matches', 'Matches'],
        ['/matches/new', '+ Match'],
        ['/scoreboard', 'Scoreboard'],
      ]);
      expect(classesOf(byText(row, 'a', 'Matches'))).toContain('bg-green-600');
      expect(classesOf(byText(row, 'a', 'Dashboard'))).not.toContain('bg-green-600');
      expect(row.querySelector('[title="alex"]')?.textContent).toContain('alex');
      expect(view.container.querySelector('a[href="/login"]')).toBeNull();
      expect(menuButton().getAttribute('aria-expanded')).toBe('false');
      expect(menuButton().getAttribute('aria-label')).toBe('Open menu');
      expect(menu()).toBeNull();
    });

    it('opens and closes the phone menu with the menu button', async () => {
      await render('/dashboard');
      await click(menuButton());
      expect(menuButton().getAttribute('aria-expanded')).toBe('true');
      expect(menuButton().getAttribute('aria-label')).toBe('Close menu');
      expect(menuButton().textContent).toContain('✕');
      const links = [...menu()!.querySelectorAll('a')];
      expect(links.map((a) => a.textContent)).toEqual(['Dashboard', 'Matches', '+ Match', 'Scoreboard']);
      expect(classesOf(links[0])).toEqual(expect.arrayContaining(['block', 'bg-green-600']));
      expect(menu()!.textContent).toContain('alex');

      await click(menuButton());
      expect(menu()).toBeNull();
      expect(menuButton().getAttribute('aria-expanded')).toBe('false');
      expect(menuButton().textContent).toContain('☰');
    });

    it('closes the menu when a menu link is followed', async () => {
      await render('/dashboard');
      await click(menuButton());
      const link = byText(menu()!, 'a', 'Matches');
      link.addEventListener('click', (e) => e.preventDefault());
      await click(link);
      expect(menu()).toBeNull();
    });

    it('closes the menu on Escape and returns focus to the menu button', async () => {
      await render('/dashboard');
      await click(menuButton());
      byText(menu()!, 'a', 'Matches').focus();
      await press(window, 'Enter');
      expect(menu()).not.toBeNull();
      await press(window, 'Escape');
      expect(menu()).toBeNull();
      expect(document.activeElement).toBe(menuButton());
    });

    it('stops listening for Escape once the menu is closed', async () => {
      await render('/dashboard');
      const remove = vi.spyOn(window, 'removeEventListener');
      await click(menuButton());
      await click(menuButton());
      expect(remove).toHaveBeenCalledWith('keydown', expect.any(Function));
      remove.mockRestore();
    });

    it('closes the menu and checks the session again after navigating', async () => {
      await render('/dashboard');
      await click(menuButton());
      nav.pathname = '/matches';
      await view.rerender(Navbar, {});
      expect(menu()).toBeNull();
      expect(fetchMock.mock.calls.filter(([url]) => url === '/api/me')).toHaveLength(2);
    });

    it('logs out from the menu', async () => {
      await render('/dashboard');
      await click(menuButton());
      await click(byText(menu()!, 'button', 'Logout'));
      expect(fetchMock).toHaveBeenCalledWith('/api/auth/logout', { method: 'POST' });
      expect(nav.router.push).toHaveBeenCalledWith('/');
      expect(nav.router.refresh).toHaveBeenCalled();
      expect(menu()).toBeNull();
      expect(menuButton()).toBeNull();
      expect(view.container.querySelector('a[href="/login"]')).not.toBeNull();
    });

    it('logs out from the desktop row', async () => {
      await render('/dashboard');
      await run(() => byText(view.container, 'button', 'Logout').click());
      expect(fetchMock).toHaveBeenCalledWith('/api/auth/logout', { method: 'POST' });
      expect(nav.router.push).toHaveBeenCalledWith('/');
    });
  });
});
