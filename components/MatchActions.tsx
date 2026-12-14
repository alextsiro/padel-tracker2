'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import PlayerCombobox, { type SelectedPlayer } from '@/components/PlayerCombobox';
import { nameLengthError, normalizeUsername } from '@/lib/name-length';
import { loginUrl } from '@/lib/redirect';

type SlotKey = 'team1_player1' | 'team1_player2' | 'team2_player1' | 'team2_player2';

const SLOTS: { key: SlotKey; label: string; accent: 'blue' | 'orange' }[] = [
  { key: 'team1_player1', label: 'Team 1, player 1', accent: 'blue' },
  { key: 'team1_player2', label: 'Team 1, player 2', accent: 'blue' },
  { key: 'team2_player1', label: 'Team 2, player 1', accent: 'orange' },
  { key: 'team2_player2', label: 'Team 2, player 2', accent: 'orange' },
];

type Props = {
  matchId: number;
  /** The four players in slot order; `id` is null for a legacy name-only slot. */
  players: SelectedPlayer[];
  team1Sets: number;
  team2Sets: number;
};

/**
 * Edit and delete controls for a match, shown only to the user who recorded
 * it. Both call /api/matches/[id] and then refresh the page, so the history
 * (and the leaderboard on its next load) shows the change at once.
 */
export default function MatchActions({ matchId, players: initialPlayers, team1Sets, team2Sets }: Props) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [players, setPlayers] = useState<Record<SlotKey, SelectedPlayer>>(() => ({
    team1_player1: initialPlayers[0],
    team1_player2: initialPlayers[1],
    team2_player1: initialPlayers[2],
    team2_player2: initialPlayers[3],
  }));
  const [sets1, setSets1] = useState(String(team1Sets));
  const [sets2, setSets2] = useState(String(team2Sets));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const excludeFor = (self: SlotKey) =>
    SLOTS.filter((s) => s.key !== self)
      .map((s) => players[s.key].id)
      .filter((id): id is number => id != null);

  async function send(method: 'PATCH' | 'DELETE', body?: unknown): Promise<boolean> {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/matches/${matchId}`, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (res.status === 401) {
        router.push(loginUrl(`${window.location.pathname}${window.location.search}`));
        return false;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || `Request failed (HTTP ${res.status})`);
        return false;
      }
      router.refresh();
      return true;
    } catch {
      setError('Network error, please try again');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!window.confirm('Delete this match? This cannot be undone.')) return;
    await send('DELETE');
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    // Same rule as the server (#120): a linked player is sent by id, so only
    // unlinked names must be 2-40 visible characters.
    for (const { key } of SLOTS) {
      const p = players[key];
      const nameError =
        p.id == null ? nameLengthError(normalizeUsername(p.username), 'Player name') : null;
      if (nameError) {
        setError(nameError);
        return;
      }
    }
    const toPayload = (p: SelectedPlayer) =>
      p.id != null ? { userId: p.id, username: p.username.trim() } : { username: p.username.trim() };
    const ok = await send('PATCH', {
      team1_player1: toPayload(players.team1_player1),
      team1_player2: toPayload(players.team1_player2),
      team2_player1: toPayload(players.team2_player1),
      team2_player2: toPayload(players.team2_player2),
      team1_sets: sets1 === '' ? undefined : Number(sets1),
      team2_sets: sets2 === '' ? undefined : Number(sets2),
    });
    if (ok) setEditing(false);
  }

  const buttonClass =
    'px-3 py-1.5 rounded-lg text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
  const setsInputClass =
    'w-20 px-3 py-2 bg-gray-800/50 border border-gray-700 rounded-lg text-white text-center font-bold focus:outline-none focus:border-green-500';

  if (!editing) {
    return (
      <div className="w-full">
        <div className="flex gap-2 sm:justify-end">
          <button
            type="button"
            onClick={() => setEditing(true)}
            disabled={busy}
            className={`${buttonClass} bg-gray-800 hover:bg-gray-700 text-white border border-gray-700`}
          >
            Edit
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={busy}
            className={`${buttonClass} bg-red-900/40 hover:bg-red-900/70 text-red-200 border border-red-800/60`}
          >
            {busy ? 'Deleting…' : 'Delete'}
          </button>
        </div>
        {error && <p className="mt-2 text-xs text-red-300" role="alert">{error}</p>}
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="w-full space-y-4 border-t border-gray-800 pt-4">
      <div className="grid sm:grid-cols-2 gap-4">
        {SLOTS.map(({ key, label, accent }) => (
          <PlayerCombobox
            key={key}
            label={label}
            accent={accent}
            value={players[key]}
            onChange={(p) => setPlayers((prev) => ({ ...prev, [key]: p }))}
            excludeIds={excludeFor(key)}
          />
        ))}
      </div>
      <div className="flex items-center gap-3 flex-wrap">
        <label className="text-sm text-gray-300 flex items-center gap-2">
          Team 1 sets
          <input
            type="number"
            min="0"
            max="20"
            required
            value={sets1}
            onChange={(e) => setSets1(e.target.value)}
            className={setsInputClass}
          />
        </label>
        <label className="text-sm text-gray-300 flex items-center gap-2">
          Team 2 sets
          <input
            type="number"
            min="0"
            max="20"
            required
            value={sets2}
            onChange={(e) => setSets2(e.target.value)}
            className={setsInputClass}
          />
        </label>
      </div>
      {error && <p className="text-sm text-red-300" role="alert">{error}</p>}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy}
          className={`${buttonClass} bg-green-600 hover:bg-green-500 text-white`}
        >
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setEditing(false);
            setError('');
            setPlayers({
              team1_player1: initialPlayers[0],
              team1_player2: initialPlayers[1],
              team2_player1: initialPlayers[2],
              team2_player2: initialPlayers[3],
            });
            setSets1(String(team1Sets));
            setSets2(String(team2Sets));
          }}
          className={`${buttonClass} bg-gray-800 hover:bg-gray-700 text-white border border-gray-700`}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
