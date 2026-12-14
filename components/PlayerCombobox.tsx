'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  NAME_LENGTH_HINT,
  nameLengthError,
  newPlayerOption,
  normalizeUsername,
} from '@/lib/name-length';

export type SelectedPlayer = {
  id: number | null;
  username: string;
};

type UserOption = {
  id: number;
  username: string;
  is_guest: boolean;
};

type Props = {
  label: string;
  value: SelectedPlayer;
  onChange: (player: SelectedPlayer) => void;
  excludeIds?: number[];
  accent?: 'blue' | 'orange';
  required?: boolean;
};

export default function PlayerCombobox({
  label,
  value,
  onChange,
  excludeIds = [],
  accent = 'blue',
  required = true,
}: Props) {
  const listId = useId();
  const hintId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<UserOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const valueRef = useRef(value);

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  const query = draft ?? value.username;

  const focusRing =
    accent === 'blue'
      ? 'focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20'
      : 'focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20';

  const fetchUsers = useCallback(async (q: string) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      params.set('limit', '15');
      const res = await fetch(`/api/users?${params}`);
      if (!res.ok) {
        setOptions([]);
        return;
      }
      const data = await res.json();
      const users = (data.users as UserOption[]).filter(
        (u) => !excludeIds.includes(u.id)
      );
      setOptions(users);
      setHighlight(0);
    } catch {
      setOptions([]);
    } finally {
      setLoading(false);
    }
  }, [excludeIds]);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false);
        setDraft(null);
        const sel = valueRef.current;
        if (sel.id == null && sel.username.trim()) {
          // keep typed new-player name via parent value; draft cleared
        }
      }
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const scheduleSearch = (q: string) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => fetchUsers(q), 180);
  };

  // Same length rule as the server (#120): a name the API would refuse,
  // such as a single emoji or blank characters, is never offered.
  const { create: newName, error: nameError } = newPlayerOption(
    query,
    options.map((o) => o.username)
  );

  const selectExisting = (user: UserOption) => {
    onChange({ id: user.id, username: user.username });
    setDraft(null);
    setOpen(false);
  };

  const selectCreate = () => {
    if (!newName) return;
    onChange({ id: null, username: newName });
    setDraft(null);
    setOpen(false);
  };

  const items: { key: string; label: string; sub?: string; action: () => void }[] = [
    ...options.map((u) => ({
      key: `u-${u.id}`,
      label: u.username,
      sub: u.is_guest ? 'Player' : 'Registered',
      action: () => selectExisting(u),
    })),
  ];

  if (newName) {
    items.push({
      key: 'create',
      label: `Create "${newName}"`,
      sub: 'New player',
      action: selectCreate,
    });
  }

  return (
    <div ref={rootRef} className="relative">
      <label className="block text-sm font-semibold text-gray-200 mb-2">
        {label}
      </label>
      <div className="relative">
        <input
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-describedby={hintId}
          autoComplete="off"
          required={required}
          value={query}
          onChange={(e) => {
            const next = e.target.value;
            setDraft(next);
            onChange({ id: null, username: next });
            setOpen(true);
            scheduleSearch(next);
          }}
          onFocus={() => {
            setOpen(true);
            fetchUsers(query);
          }}
          onKeyDown={(e) => {
            if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) {
              setOpen(true);
              fetchUsers(query);
              return;
            }
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setHighlight((h) => Math.min(h + 1, Math.max(items.length - 1, 0)));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setHighlight((h) => Math.max(h - 1, 0));
            } else if (e.key === 'Enter' && open && items[highlight]) {
              e.preventDefault();
              items[highlight].action();
            } else if (e.key === 'Escape') {
              setOpen(false);
              setDraft(null);
            }
          }}
          className={`w-full px-4 py-3 bg-gray-800/50 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none transition font-medium pr-16 ${focusRing}`}
          placeholder="Search or type a name"
        />
        {value.id != null && (
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-green-400 font-medium">
            ✓ linked
          </span>
        )}
        {value.id == null && nameLengthError(normalizeUsername(value.username), 'Player name') === null && (
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-amber-400 font-medium">
            new
          </span>
        )}
      </div>

      <p id={hintId} className="mt-1 text-xs text-gray-500">
        New player names: {NAME_LENGTH_HINT}
      </p>

      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-30 mt-1 w-full max-h-56 overflow-auto rounded-lg border border-gray-700 bg-gray-900 shadow-xl"
        >
          {loading && options.length === 0 && (
            <li className="px-4 py-3 text-sm text-gray-500">Searching…</li>
          )}
          {!loading && items.length === 0 && !nameError && (
            <li className="px-4 py-3 text-sm text-gray-500">
              {query.trim() ? 'No matches' : `Type a name (${NAME_LENGTH_HINT}) to create a player`}
            </li>
          )}
          {nameError && (
            <li className="px-4 py-3 text-sm text-amber-400">
              {nameError} to create a new player
            </li>
          )}
          {items.map((item, i) => (
            <li
              key={item.key}
              role="option"
              aria-selected={i === highlight}
              className={`px-4 py-2.5 cursor-pointer flex items-center justify-between gap-2 ${
                i === highlight ? 'bg-gray-800 text-white' : 'text-gray-200 hover:bg-gray-800/80'
              }`}
              onMouseEnter={() => setHighlight(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                item.action();
              }}
            >
              <span className="font-medium truncate">{item.label}</span>
              {item.sub && (
                <span className="text-xs text-gray-500 shrink-0">{item.sub}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
