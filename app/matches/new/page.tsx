'use client';

import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import PlayerCombobox, { type SelectedPlayer } from '@/components/PlayerCombobox';
import { legacyNameKey, nameLengthError, normalizeUsername } from '@/lib/name-length';
import { loginUrl } from '@/lib/redirect';

const emptyPlayer = (): SelectedPlayer => ({ id: null, username: '' });

export default function NewMatchPage() {
  const router = useRouter();
  const [authChecked, setAuthChecked] = useState(false);
  const [players, setPlayers] = useState({
    team1_player1: emptyPlayer(),
    team1_player2: emptyPlayer(),
    team2_player1: emptyPlayer(),
    team2_player2: emptyPlayer(),
  });
  const [team1_sets, setTeam1Sets] = useState('');
  const [team2_sets, setTeam2Sets] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    fetch('/api/me').then(r => r.json()).then(d => {
      if (!d.user) {
        router.replace(loginUrl('/matches/new'));
      } else {
        setAuthChecked(true);
      }
    });
  }, [router]);

  const setPlayer = (key: keyof typeof players, player: SelectedPlayer) => {
    setPlayers(prev => ({ ...prev, [key]: player }));
  };

  const selectedIds = useMemo(() => {
    return Object.values(players)
      .map(p => p.id)
      .filter((id): id is number => id != null);
  }, [players]);

  const excludeFor = (selfKey: keyof typeof players) => {
    return Object.entries(players)
      .filter(([k]) => k !== selfKey)
      .map(([, p]) => p.id)
      .filter((id): id is number => id != null);
  };

  if (!authChecked) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="text-center">
          <div className="animate-spin text-4xl mb-3">⚡</div>
          <div className="text-gray-400">Loading...</div>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const t1Sets = parseInt(team1_sets);
    const t2Sets = parseInt(team2_sets);

    if (isNaN(t1Sets) || isNaN(t2Sets)) {
      setError('❌ Sets must be valid numbers');
      return;
    }

    const slots = [
      players.team1_player1,
      players.team1_player2,
      players.team2_player1,
      players.team2_player2,
    ];

    for (const p of slots) {
      if (!p.username.trim()) {
        setError('❌ Please assign all four players');
        return;
      }
      // A linked player is sent by id; only new names must meet the rule (#120).
      const nameError =
        p.id == null ? nameLengthError(normalizeUsername(p.username), 'Player name') : null;
      if (nameError) {
        setError(`❌ ${nameError}`);
        return;
      }
    }

    const names = slots.map(p => legacyNameKey(p.username));
    if (new Set(names).size !== 4) {
      setError('❌ All four players must be different');
      return;
    }

    const ids = slots.map(p => p.id).filter((id): id is number => id != null);
    if (ids.length > 0 && new Set(ids).size !== ids.length) {
      setError('❌ Same player selected twice — pick different users');
      return;
    }

    setLoading(true);
    const toPayload = (p: SelectedPlayer) =>
      p.id != null
        ? { userId: p.id, username: p.username.trim() }
        : { username: p.username.trim() };

    const res = await fetch('/api/matches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        team1_player1: toPayload(players.team1_player1),
        team1_player2: toPayload(players.team1_player2),
        team2_player1: toPayload(players.team2_player1),
        team2_player2: toPayload(players.team2_player2),
        team1_sets: t1Sets,
        team2_sets: t2Sets,
      }),
    });

    const data = await res.json();
    setLoading(false);

    if (!res.ok) {
      if (res.status === 401) {
        router.push(loginUrl('/matches/new'));
        return;
      }
      setError(data.error || 'Failed to record match');
    } else {
      setSuccess(true);
      setTimeout(() => router.push('/dashboard'), 1500);
    }
  };

  const t1Sets = team1_sets ? parseInt(team1_sets) : 0;
  const t2Sets = team2_sets ? parseInt(team2_sets) : 0;
  const team1Won = t1Sets > t2Sets && (team1_sets || team2_sets);
  const team2Won = t2Sets > t1Sets && (team1_sets || team2_sets);
  const isDraw = t1Sets === t2Sets && (team1_sets || team2_sets);

  const allNamed =
    players.team1_player1.username &&
    players.team1_player2.username &&
    players.team2_player1.username &&
    players.team2_player2.username;

  return (
    <div className="max-w-5xl mx-auto">
      <div className="mb-6 flex items-center gap-2 text-sm">
        <Link href="/dashboard" className="text-gray-400 hover:text-white transition">
          Dashboard
        </Link>
        <span className="text-gray-600">/</span>
        <span className="text-green-400">Record Match</span>
      </div>

      <div className="bg-gradient-to-br from-gray-900 to-gray-950 border border-gray-800 rounded-2xl p-10 shadow-2xl">
        <div className="mb-10">
          <h1 className="text-4xl font-bold text-white flex items-center gap-3">
            🎾 New Match
          </h1>
          <p className="text-gray-400 mt-3 text-lg">
            Pick existing players from the list, or create a new one only if they are not registered yet
          </p>
        </div>

        {success && (
          <div className="mb-8 p-5 bg-green-900/30 border border-green-700/50 rounded-xl text-green-300 text-center font-semibold animate-pulse text-lg">
            ✅ Match recorded successfully! Redirecting...
          </div>
        )}

        {error && (
          <div className="mb-8 p-5 bg-red-900/20 border border-red-700/50 rounded-xl text-red-300 text-sm animate-pulse">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-10">
          <div className="grid lg:grid-cols-2 gap-10">
            <div className="space-y-6">
              <div className="flex items-center gap-3 mb-6">
                <div className="w-12 h-12 rounded-full bg-gradient-to-br from-blue-600 to-blue-500 flex items-center justify-center font-bold text-white text-xl">1</div>
                <div>
                  <div className="text-2xl font-bold text-white">Team 1</div>
                  <div className="text-gray-400 text-sm">Select or create players</div>
                </div>
              </div>

              <PlayerCombobox
                label="👤 Player 1"
                accent="blue"
                value={players.team1_player1}
                onChange={p => setPlayer('team1_player1', p)}
                excludeIds={excludeFor('team1_player1')}
              />

              <PlayerCombobox
                label="👤 Player 2"
                accent="blue"
                value={players.team1_player2}
                onChange={p => setPlayer('team1_player2', p)}
                excludeIds={excludeFor('team1_player2')}
              />

              <div className="bg-blue-600/10 border border-blue-600/30 rounded-lg p-4 mt-6">
                <label className="block text-sm font-semibold text-gray-200 mb-3">
                  🏆 Sets Won
                </label>
                <input
                  type="number"
                  required
                  min="0"
                  max="20"
                  value={team1_sets}
                  onChange={e => setTeam1Sets(e.target.value)}
                  className="w-full px-4 py-4 bg-gray-800/50 border border-blue-700/30 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition text-3xl font-black text-center"
                  placeholder="0"
                />
              </div>
            </div>

            <div className="space-y-6">
              <div className="flex items-center gap-3 mb-6">
                <div className="w-12 h-12 rounded-full bg-gradient-to-br from-orange-600 to-orange-500 flex items-center justify-center font-bold text-white text-xl">2</div>
                <div>
                  <div className="text-2xl font-bold text-white">Team 2</div>
                  <div className="text-gray-400 text-sm">Select or create players</div>
                </div>
              </div>

              <PlayerCombobox
                label="👤 Player 1"
                accent="orange"
                value={players.team2_player1}
                onChange={p => setPlayer('team2_player1', p)}
                excludeIds={excludeFor('team2_player1')}
              />

              <PlayerCombobox
                label="👤 Player 2"
                accent="orange"
                value={players.team2_player2}
                onChange={p => setPlayer('team2_player2', p)}
                excludeIds={excludeFor('team2_player2')}
              />

              <div className="bg-orange-600/10 border border-orange-600/30 rounded-lg p-4 mt-6">
                <label className="block text-sm font-semibold text-gray-200 mb-3">
                  🏆 Sets Won
                </label>
                <input
                  type="number"
                  required
                  min="0"
                  max="20"
                  value={team2_sets}
                  onChange={e => setTeam2Sets(e.target.value)}
                  className="w-full px-4 py-4 bg-gray-800/50 border border-orange-700/30 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 transition text-3xl font-black text-center"
                  placeholder="0"
                />
              </div>
            </div>
          </div>

          {(team1_sets || team2_sets) && allNamed && (
            <div className="bg-gradient-to-r from-gray-800 to-gray-900 border border-gray-700 rounded-xl p-8 text-center">
              <div className="text-sm text-gray-400 mb-6 uppercase tracking-widest font-semibold">Match Summary</div>

              <div className="grid grid-cols-3 gap-6 mb-6">
                <div>
                  <div className="text-sm text-gray-400 mb-2">TEAM 1</div>
                  <div className={`text-sm font-medium mb-3 ${team1Won ? 'text-green-400' : isDraw ? 'text-yellow-400' : 'text-gray-400'}`}>
                    {players.team1_player1.username} & {players.team1_player2.username}
                  </div>
                  <div className={`text-5xl font-black ${team1Won ? 'text-green-400' : isDraw ? 'text-yellow-400' : 'text-gray-500'}`}>
                    {t1Sets}
                  </div>
                  <div className="text-xs text-gray-500 mt-2">Sets</div>
                </div>

                <div className="flex items-center justify-center">
                  <div className="text-gray-600 text-3xl font-bold">VS</div>
                </div>

                <div>
                  <div className="text-sm text-gray-400 mb-2">TEAM 2</div>
                  <div className={`text-sm font-medium mb-3 ${team2Won ? 'text-green-400' : isDraw ? 'text-yellow-400' : 'text-gray-400'}`}>
                    {players.team2_player1.username} & {players.team2_player2.username}
                  </div>
                  <div className={`text-5xl font-black ${team2Won ? 'text-green-400' : isDraw ? 'text-yellow-400' : 'text-gray-500'}`}>
                    {t2Sets}
                  </div>
                  <div className="text-xs text-gray-500 mt-2">Sets</div>
                </div>
              </div>

              <div className="pt-6 border-t border-gray-700">
                {isDraw ? (
                  <span className="text-yellow-400 font-bold text-lg">🤝 Match is tied</span>
                ) : team1Won ? (
                  <span className="text-green-400 font-bold text-lg">
                    🏆 {players.team1_player1.username} & {players.team1_player2.username} win!
                  </span>
                ) : (
                  <span className="text-green-400 font-bold text-lg">
                    🏆 {players.team2_player1.username} & {players.team2_player2.username} win!
                  </span>
                )}
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading || success}
            className="w-full py-4 bg-gradient-to-r from-green-600 to-green-500 hover:from-green-500 hover:to-green-400 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-lg transition-all transform hover:scale-105 text-lg shadow-lg hover:shadow-green-500/50"
          >
            {loading ? '⏳ Recording Match...' : success ? '✅ Match Recorded!' : '🚀 Record Match'}
          </button>
        </form>
      </div>

      <div className="mt-8 grid md:grid-cols-3 gap-4">
        <div className="bg-gray-800/30 border border-gray-700/30 rounded-lg p-5">
          <div className="text-2xl mb-2">🔍</div>
          <div className="text-sm font-semibold text-white mb-1">Pick Existing</div>
          <div className="text-xs text-gray-400">
            Autofill from registered players to keep stats on one profile
            {selectedIds.length > 0 ? ` · ${selectedIds.length} linked` : ''}
          </div>
        </div>
        <div className="bg-gray-800/30 border border-gray-700/30 rounded-lg p-5">
          <div className="text-2xl mb-2">➕</div>
          <div className="text-sm font-semibold text-white mb-1">Create If Missing</div>
          <div className="text-xs text-gray-400">New names become guest players — no duplicate accounts</div>
        </div>
        <div className="bg-gray-800/30 border border-gray-700/30 rounded-lg p-5">
          <div className="text-2xl mb-2">📊</div>
          <div className="text-sm font-semibold text-white mb-1">Aggregated Stats</div>
          <div className="text-xs text-gray-400">Matches roll up to each user on the leaderboard</div>
        </div>
      </div>
    </div>
  );
}
