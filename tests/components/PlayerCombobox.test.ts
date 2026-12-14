// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { jsonResponse, mount, press, run, type, type Mounted } from './dom';
import PlayerCombobox, { type SelectedPlayer } from '@/components/PlayerCombobox';

type HarnessProps = {
  initial: SelectedPlayer;
  onChange: (p: SelectedPlayer) => void;
  excludeIds?: number[];
};

/** Holds the value the way a parent form does, so typing updates the field. */
function Harness({ initial, onChange, excludeIds }: HarnessProps) {
  const [value, setValue] = useState(initial);
  return createElement(PlayerCombobox, {
    label: 'Team 1, player 1',
    value,
    excludeIds,
    onChange: (p: SelectedPlayer) => {
      onChange(p);
      setValue(p);
    },
  });
}

const USERS = [
  { id: 1, username: 'Alex', is_guest: false },
  { id: 2, username: 'Alma', is_guest: true },
  { id: 3, username: 'Alfie', is_guest: false },
];

let view: Mounted;
const fetchMock = vi.fn<typeof fetch>();
const onChange = vi.fn<(p: SelectedPlayer) => void>();

async function render(initial: SelectedPlayer = { id: null, username: '' }, excludeIds?: number[]) {
  view = await mount(Harness, { initial, onChange, excludeIds });
}

function input(): HTMLInputElement {
  return view.container.querySelector<HTMLInputElement>('input[role="combobox"]')!;
}

function listbox(): HTMLElement | null {
  return view.container.querySelector('[role="listbox"]');
}

function listItems(): string[] {
  return [...(listbox()?.querySelectorAll('li') ?? [])].map((li) => li.textContent ?? '');
}

/** The status badges next to the input, such as `new` and `✓ linked`. */
function badges(): string[] {
  return [...view.container.querySelectorAll('input[role="combobox"] ~ span')].map(
    (el) => el.textContent?.trim() ?? '',
  );
}

function options(): HTMLElement[] {
  return [...view.container.querySelectorAll<HTMLElement>('[role="option"]')];
}

function highlighted(): string | undefined {
  return options().find((o) => o.getAttribute('aria-selected') === 'true')?.textContent ?? undefined;
}

function focusInput(): Promise<void> {
  return run(() => input().focus());
}

function mouse(el: Element, kind: 'mousedown' | 'mouseover'): Promise<void> {
  return run(() => {
    el.dispatchEvent(new MouseEvent(kind, { bubbles: true, cancelable: true }));
  });
}

function requestedUrl(call = 0): string {
  return String(fetchMock.mock.calls[call][0]);
}

describe('PlayerCombobox', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async () => jsonResponse(200, { users: USERS }));
  });

  afterEach(async () => {
    await view?.unmount();
    fetchMock.mockReset();
    onChange.mockReset();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe('rendering', () => {
    function html(props: Partial<Parameters<typeof PlayerCombobox>[0]> = {}): string {
      return renderToStaticMarkup(
        createElement(PlayerCombobox, {
          label: 'Team 2, player 1',
          value: { id: null, username: '' },
          onChange: () => {},
          ...props,
        }),
      );
    }

    it('shows the label, the length hint and a closed, required field', () => {
      const out = html();
      expect(out).toContain('Team 2, player 1</label>');
      expect(out).toContain('New player names: 2–40 characters');
      expect(out).toContain('aria-expanded="false"');
      expect(out).toContain('required=""');
      expect(out).toContain('focus:border-blue-500');
      expect(out).not.toContain('role="listbox"');
      expect(out).not.toContain('✓ linked');
      expect(out).not.toContain('>new<');
    });

    it('uses the orange accent and can be optional', () => {
      const out = html({ accent: 'orange', required: false });
      expect(out).toContain('focus:border-orange-500');
      expect(out).not.toContain('focus:border-blue-500');
      expect(out).not.toContain('required=""');
    });

    it('marks a linked player', () => {
      const out = html({ value: { id: 4, username: 'Alex' } });
      expect(out).toContain('value="Alex"');
      expect(out).toContain('✓ linked');
      expect(out).not.toContain('>new<');
    });

    it('marks a valid unlinked name as new, but not a too-short one', () => {
      expect(html({ value: { id: null, username: 'Sam' } })).toContain('>new<');
      expect(html({ value: { id: null, username: 'S' } })).not.toContain('>new<');
    });
  });

  describe('searching', () => {
    it('opens on focus and lists the players found', async () => {
      await render();
      await focusInput();
      expect(input().getAttribute('aria-expanded')).toBe('true');
      expect(requestedUrl()).toBe('/api/users?limit=15');
      expect(listItems()).toEqual(['AlexRegistered', 'AlmaPlayer', 'AlfieRegistered']);
      expect(highlighted()).toBe('AlexRegistered');
    });

    it('searches for the current name and leaves out excluded players', async () => {
      await render({ id: null, username: ' Al ' }, [2]);
      await focusInput();
      expect(requestedUrl()).toBe('/api/users?q=Al&limit=15');
      expect(listItems()).toEqual(['AlexRegistered', 'AlfieRegistered', 'Create "Al"New player']);
    });

    it('shows that it is searching while the request is pending', async () => {
      fetchMock.mockReturnValue(new Promise(() => {}));
      await render();
      await focusInput();
      expect(listItems()).toEqual(['Searching…']);
    });

    it('explains how to create a player when nothing is found for an empty field', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { users: [] }));
      await render();
      await focusInput();
      expect(listItems()).toEqual(['Type a name (2–40 characters) to create a player']);
    });

    it('treats a field of only spaces as empty', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { users: [] }));
      await render({ id: null, username: '   ' });
      await focusInput();
      expect(requestedUrl()).toBe('/api/users?limit=15');
      expect(listItems()).toEqual(['Type a name (2–40 characters) to create a player']);
    });

    it.each([
      ['an error status', () => Promise.resolve(jsonResponse(500, { error: 'x' }))],
      ['a network error', () => Promise.reject(new TypeError('offline'))],
    ])('lists nothing after %s', async (_, response) => {
      fetchMock.mockImplementation(response);
      await render();
      await focusInput();
      expect(options()).toHaveLength(0);
      expect(listItems()).toEqual(['Type a name (2–40 characters) to create a player']);
    });

    it('searches once, shortly after the user stops typing', async () => {
      vi.useFakeTimers();
      await render();
      await type(input(), 'A');
      await type(input(), 'Al');
      expect(onChange).toHaveBeenLastCalledWith({ id: null, username: 'Al' });
      expect(input().getAttribute('aria-expanded')).toBe('true');
      expect(fetchMock).not.toHaveBeenCalled();
      await run(() => vi.advanceTimersByTime(180));
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(requestedUrl()).toBe('/api/users?q=Al&limit=15');
    });

    it('explains why a typed name cannot be created', async () => {
      vi.useFakeTimers();
      fetchMock.mockResolvedValue(jsonResponse(200, { users: [] }));
      await render();
      await type(input(), 'A');
      expect(listItems()).toEqual(['Player name must be at least 2 characters to create a new player']);
      await run(() => vi.advanceTimersByTime(180));
      expect(requestedUrl()).toBe('/api/users?q=A&limit=15');
      expect(listItems()).toEqual(['Player name must be at least 2 characters to create a new player']);
    });

    it('offers no create option for a name that is already listed', async () => {
      await render({ id: null, username: 'alex' });
      await focusInput();
      expect(listItems()).not.toContain('Create "alex"New player');
    });
  });

  describe('choosing', () => {
    it('picks a player with the mouse', async () => {
      await render();
      await focusInput();
      await mouse(options()[1], 'mouseover');
      expect(highlighted()).toBe('AlmaPlayer');
      await mouse(options()[1], 'mousedown');
      expect(onChange).toHaveBeenLastCalledWith({ id: 2, username: 'Alma' });
      expect(listbox()).toBeNull();
      expect(input().value).toBe('Alma');
      expect(view.container.textContent).toContain('✓ linked');
    });

    it('moves the highlight with the arrow keys and picks with Enter', async () => {
      await render();
      await focusInput();
      await press(input(), 'ArrowDown');
      await press(input(), 'ArrowDown');
      await press(input(), 'ArrowDown');
      expect(highlighted()).toBe('AlfieRegistered');
      await press(input(), 'ArrowUp');
      await press(input(), 'ArrowUp');
      await press(input(), 'ArrowUp');
      expect(highlighted()).toBe('AlexRegistered');
      await press(input(), 'ArrowDown');
      await press(input(), 'Enter');
      expect(onChange).toHaveBeenLastCalledWith({ id: 2, username: 'Alma' });
      expect(listbox()).toBeNull();
    });

    it('creates a new player from the typed name', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { users: [] }));
      await render({ id: null, username: '  Sam   Lee ' });
      await focusInput();
      expect(listItems()).toEqual(['Create "Sam Lee"New player']);
      await press(input(), 'Enter');
      expect(onChange).toHaveBeenLastCalledWith({ id: null, username: 'Sam Lee' });
      expect(listbox()).toBeNull();
    });

    it('opens the list again with ArrowDown or Enter after Escape', async () => {
      await render();
      await focusInput();
      await press(input(), 'Escape');
      expect(listbox()).toBeNull();
      await press(input(), 'ArrowDown');
      expect(listbox()).not.toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await press(input(), 'Escape');
      await press(input(), 'Enter');
      expect(listbox()).not.toBeNull();
      expect(onChange).not.toHaveBeenCalled();
    });

    it('does nothing on Enter when no option is listed', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { users: [] }));
      await render();
      await focusInput();
      await press(input(), 'Enter');
      expect(listbox()).not.toBeNull();
      expect(onChange).not.toHaveBeenCalled();
    });

    it('closes when the user clicks elsewhere, not when clicking inside', async () => {
      await render();
      await focusInput();
      await mouse(view.container.querySelector('label')!, 'mousedown');
      expect(listbox()).not.toBeNull();
      await mouse(document.body, 'mousedown');
      expect(listbox()).toBeNull();
      expect(input().getAttribute('aria-expanded')).toBe('false');
    });

    it('keeps a typed new name when the user clicks elsewhere', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { users: [] }));
      await render();
      await type(input(), 'Sam');
      await mouse(document.body, 'mousedown');
      expect(listbox()).toBeNull();
      expect(onChange).toHaveBeenLastCalledWith({ id: null, username: 'Sam' });
      expect(input().value).toBe('Sam');
      expect(badges()).toEqual(['new']);
    });
  });
});
