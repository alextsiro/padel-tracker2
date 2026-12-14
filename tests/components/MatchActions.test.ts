// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { byText, click, jsonResponse, mount, run, submit, type, type Mounted } from './dom';
import type { SelectedPlayer } from '@/components/PlayerCombobox';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));

vi.mock('next/navigation', () => ({
  useRouter: () => router,
}));

import MatchActions from '@/components/MatchActions';

const PLAYERS: SelectedPlayer[] = [
  { id: 1, username: 'Alex' },
  { id: 2, username: 'Bea' },
  { id: null, username: 'Old Name' },
  { id: 4, username: 'Dan' },
];

let view: Mounted;
let matchResponse: () => Promise<Response>;
const fetchMock = vi.fn<typeof fetch>();

async function render(): Promise<void> {
  view = await mount(MatchActions, { matchId: 7, players: PLAYERS, team1Sets: 2, team2Sets: 1 });
}

function button(text: string): HTMLButtonElement {
  return byText(view.container, 'button', text) as HTMLButtonElement;
}

function alertText(): string | null {
  return view.container.querySelector('[role="alert"]')?.textContent ?? null;
}

function comboboxes(): HTMLInputElement[] {
  return [...view.container.querySelectorAll<HTMLInputElement>('input[role="combobox"]')];
}

function setsInputs(): HTMLInputElement[] {
  return [...view.container.querySelectorAll<HTMLInputElement>('input[type="number"]')];
}

function matchCalls() {
  return fetchMock.mock.calls.filter(([url]) => url === '/api/matches/7');
}

function sentBody(): unknown {
  return JSON.parse(String(matchCalls()[0][1]!.body));
}

function save(): Promise<void> {
  return submit(view.container.querySelector('form')!);
}

describe('MatchActions', () => {
  beforeEach(() => {
    // The player fields search 180 ms after typing; fake timers keep those
    // searches from running after a test ends.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    matchResponse = async () => jsonResponse(200, { ok: true });
    fetchMock.mockImplementation(async (url) =>
      String(url).startsWith('/api/users')
        ? jsonResponse(200, {
            users: [
              { id: 1, username: 'Alex', is_guest: false },
              { id: 2, username: 'Bea', is_guest: false },
              { id: 4, username: 'Dan', is_guest: false },
              { id: 9, username: 'Eve', is_guest: true },
            ],
          })
        : matchResponse(),
    );
    vi.stubGlobal('fetch', fetchMock);
    window.history.replaceState(null, '', '/matches?page=2');
  });

  afterEach(async () => {
    await view.unmount();
    fetchMock.mockReset();
    router.push.mockReset();
    router.refresh.mockReset();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('shows the Edit and Delete buttons', async () => {
    await render();
    expect(button('Edit').disabled).toBe(false);
    expect(button('Delete').disabled).toBe(false);
    expect(view.container.querySelector('form')).toBeNull();
    expect(alertText()).toBeNull();
  });

  describe('deleting', () => {
    it('does nothing when the user cancels the confirmation', async () => {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      await render();
      await click(button('Delete'));
      expect(confirm).toHaveBeenCalledWith('Delete this match? This cannot be undone.');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('deletes the match and refreshes the page', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      let resolve!: (r: Response) => void;
      matchResponse = () => new Promise((r) => (resolve = r));
      await render();
      await click(button('Delete'));
      expect(fetchMock).toHaveBeenCalledWith('/api/matches/7', {
        method: 'DELETE',
        headers: undefined,
        body: undefined,
      });
      expect(button('Deleting…').disabled).toBe(true);
      expect(button('Edit').disabled).toBe(true);

      await run(() => resolve(jsonResponse(200, { ok: true })));
      expect(router.refresh).toHaveBeenCalled();
      expect(button('Delete').disabled).toBe(false);
      expect(alertText()).toBeNull();
    });

    it('sends the user to log in, back to this page, when the session has ended', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      matchResponse = async () => jsonResponse(401, { error: 'Unauthorized' });
      await render();
      await click(button('Delete'));
      expect(router.push).toHaveBeenCalledWith('/login?next=%2Fmatches%3Fpage%3D2');
      expect(router.refresh).not.toHaveBeenCalled();
    });

    it.each([
      ['the API error', async () => jsonResponse(403, { error: 'Only the creator can delete' }), 'Only the creator can delete'],
      ['the status when the body has no error', async () => new Response('oops', { status: 500 }), 'Request failed (HTTP 500)'],
      ['a network error', () => Promise.reject(new TypeError('offline')), 'Network error, please try again'],
    ])('shows %s', async (_, response, message) => {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      matchResponse = response;
      await render();
      await click(button('Delete'));
      expect(alertText()).toBe(message);
      expect(router.refresh).not.toHaveBeenCalled();
      expect(button('Delete').disabled).toBe(false);
    });
  });

  describe('editing', () => {
    it('shows the four players and the sets', async () => {
      await render();
      await click(button('Edit'));
      const labels = [...view.container.querySelectorAll('label.block')].map((l) => l.textContent);
      expect(labels).toEqual(['Team 1, player 1', 'Team 1, player 2', 'Team 2, player 1', 'Team 2, player 2']);
      expect(comboboxes().map((c) => c.value)).toEqual(['Alex', 'Bea', 'Old Name', 'Dan']);
      expect(comboboxes()[2].className).toContain('focus:border-orange-500');
      expect(setsInputs().map((i) => i.value)).toEqual(['2', '1']);
      expect(button('Save').disabled).toBe(false);
    });

    it('does not offer players already in the other slots', async () => {
      await render();
      await click(button('Edit'));
      await run(() => comboboxes()[0].focus());
      const offered = [...view.container.querySelectorAll('[role="option"]')].map(
        (o) => o.firstChild?.textContent,
      );
      expect(offered).toEqual(['Alex', 'Eve']);
    });

    it('saves the changed players and sets, then closes the form', async () => {
      await render();
      await click(button('Edit'));
      await type(comboboxes()[1], ' Zoe ');
      await type(setsInputs()[0], '3');
      await type(setsInputs()[1], '');
      await save();
      expect(matchCalls()[0][1]).toMatchObject({
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
      });
      expect(sentBody()).toEqual({
        team1_player1: { userId: 1, username: 'Alex' },
        team1_player2: { username: 'Zoe' },
        team2_player1: { username: 'Old Name' },
        team2_player2: { userId: 4, username: 'Dan' },
        team1_sets: 3,
      });
      expect(router.refresh).toHaveBeenCalled();
      expect(view.container.querySelector('form')).toBeNull();
      expect(button('Edit')).toBeTruthy();
    });

    it('refuses an unlinked name that is too short without calling the API', async () => {
      await render();
      await click(button('Edit'));
      await type(comboboxes()[3], 'Z');
      await save();
      expect(alertText()).toBe('Player name must be at least 2 characters');
      expect(matchCalls()).toHaveLength(0);
    });

    it('keeps the form open with the error when saving fails', async () => {
      let resolve!: (r: Response) => void;
      matchResponse = () => new Promise((r) => (resolve = r));
      await render();
      await click(button('Edit'));
      await save();
      expect(button('Saving…').disabled).toBe(true);
      expect(button('Cancel').disabled).toBe(true);
      await run(() => resolve(jsonResponse(400, { error: 'Sets must differ' })));
      expect(alertText()).toBe('Sets must differ');
      expect(view.container.querySelector('form')).not.toBeNull();
      expect(button('Save').disabled).toBe(false);
    });

    it('drops unsaved changes on Cancel', async () => {
      matchResponse = async () => jsonResponse(400, { error: 'Sets must differ' });
      await render();
      await click(button('Edit'));
      await type(comboboxes()[0], 'Zed');
      await type(setsInputs()[1], '5');
      await save();
      expect(alertText()).toBe('Sets must differ');
      await click(button('Cancel'));
      expect(view.container.querySelector('form')).toBeNull();
      expect(alertText()).toBeNull();
      await click(button('Edit'));
      expect(comboboxes().map((c) => c.value)).toEqual(['Alex', 'Bea', 'Old Name', 'Dan']);
      expect(setsInputs().map((i) => i.value)).toEqual(['2', '1']);
    });
  });
});
