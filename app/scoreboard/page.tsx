import { getDb } from '@/lib/db';
import { computeLeaderboard } from '@/lib/stats';
import Link from 'next/link';

interface Match {
  id: number;
  team1_player1: string;
  team1_player2: string;
  team2_player1: string;
  team2_player2: string;
  team1_sets: number;
  team2_sets: number;
  created_at: string;
  recorded_by: string;
}

export const dynamic = 'force-dynamic';

export default async function ScoreboardPage() {
  const db = await getDb();

  const { rows: matches } = await db.execute(`
    SELECT m.*, u.username as recorded_by
    FROM matches m
    JOIN users u ON m.created_by = u.id
    ORDER BY m.created_at DESC
    LIMIT 20
  `) as unknown as { rows: Match[] };

  const totalMatchesResult = await db.execute('SELECT COUNT(*) as count FROM matches');
  const totalMatchCount = Number(totalMatchesResult.rows[0].count);

  const rawLeaderboard = await computeLeaderboard(db);
  const leaderboard = rawLeaderboard.map((s) => ({
    userId: s.user_id,
    name: s.player_name,
    wins: s.wins,
    losses: s.losses,
    draws: s.draws,
    setsFor: s.sets_for,
    setsAgainst: s.sets_against,
    matches: s.matches_played,
    points: s.points,
    setDiff: s.set_difference,
    winRate: Math.round(s.win_percentage),
  }));

  // Users link to their profile. Legacy name-only players have synthetic
  // negative ids that are not lasting references, so they have no profile.
  const playerName = (entry: { userId: number; name: string }) =>
    entry.userId > 0 ? (
      <Link href={`/players/${entry.userId}`} className="hover:text-green-400 hover:underline">
        {entry.name}
      </Link>
    ) : (
      entry.name
    );

  const rankEmoji = (i: number) => i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}`;

  return (
    <div className="space-y-10">
      {/* Header Section */}
      <div className="bg-gradient-to-r from-purple-600/20 to-pink-600/20 border border-purple-600/30 rounded-2xl p-8">
        <h1 className="text-4xl font-bold text-white flex items-center gap-3">
          🏆 Player Leaderboard
        </h1>
        <p className="text-gray-300 mt-3">
          Rankings based on <span className="font-semibold text-green-400">Wins (3pts)</span>, <span className="font-semibold text-yellow-400">Draws (1pt)</span>, and <span className="font-semibold text-purple-400">Set Difference</span>
        </p>
      </div>

      {/* Stats Overview */}
      {leaderboard.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-gradient-to-br from-green-900/30 to-green-900/10 border border-green-600/30 rounded-xl p-5">
            <div className="text-sm text-gray-400 mb-1">Total Players</div>
            <div className="text-3xl font-bold text-green-400">{leaderboard.length}</div>
          </div>
          <div className="bg-gradient-to-br from-blue-900/30 to-blue-900/10 border border-blue-600/30 rounded-xl p-5">
            <div className="text-sm text-gray-400 mb-1">Total Matches</div>
            <div className="text-3xl font-bold text-blue-400">{totalMatchCount}</div>
          </div>
          <div className="bg-gradient-to-br from-orange-900/30 to-orange-900/10 border border-orange-600/30 rounded-xl p-5">
            <div className="text-sm text-gray-400 mb-1">Top Player</div>
            <div className="text-lg font-bold text-orange-400">{leaderboard[0]?.name || '—'}</div>
          </div>
        </div>
      )}

      {/* Leaderboard */}
      {leaderboard.length === 0 ? (
        <div className="bg-gradient-to-br from-gray-900 to-gray-950 border-2 border-dashed border-gray-700 rounded-xl p-12 text-center">
          <div className="text-6xl mb-4">🎾</div>
          <h2 className="text-2xl font-bold text-white mb-2">No matches yet</h2>
          <p className="text-gray-400 mb-6">Be the first to record a match and start competing!</p>
          <Link
            href="/matches/new"
            className="inline-block px-6 py-3 bg-green-600 hover:bg-green-500 text-white font-semibold rounded-lg transition-colors"
          >
            Record First Match
          </Link>
        </div>
      ) : (
        <div className="space-y-2">
          {/* Desktop Table */}
          <div className="hidden md:block bg-gradient-to-br from-gray-900 to-gray-950 border border-gray-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-800/50 border-b border-gray-700 text-gray-400 text-xs uppercase tracking-wider">
                    <th className="text-left px-6 py-4">#</th>
                    <th className="text-left px-6 py-4">Player</th>
                    <th className="text-center px-4 py-4">Played</th>
                    <th className="text-center px-4 py-4">
                      <span className="text-green-400">W</span>
                    </th>
                    <th className="text-center px-4 py-4">
                      <span className="text-yellow-400">D</span>
                    </th>
                    <th className="text-center px-4 py-4">
                      <span className="text-red-400">L</span>
                    </th>
                    <th className="text-center px-4 py-4">SF</th>
                    <th className="text-center px-4 py-4">SA</th>
                    <th className="text-center px-4 py-4 text-purple-400">SD</th>
                    <th className="text-center px-4 py-4">Win %</th>
                    <th className="text-center px-6 py-4 text-green-400 font-bold text-base">Pts</th>
                  </tr>
                </thead>
                <tbody>
                  {leaderboard.map((entry, i) => (
                    <tr
                      key={entry.userId}
                      className={`border-b border-gray-700/30 hover:bg-gray-800/40 transition-colors ${
                        i < 3 ? 'bg-gray-800/30' : ''
                      }`}
                    >
                      <td className="px-6 py-4 text-2xl">{rankEmoji(i)}</td>
                      <td className="px-6 py-4">
                        <div className="font-bold text-white text-base">{playerName(entry)}</div>
                      </td>
                      <td className="px-4 py-4 text-center text-gray-300 font-medium">{entry.matches}</td>
                      <td className="px-4 py-4 text-center">
                        <span className="bg-green-600/20 text-green-400 px-2 py-1 rounded font-semibold">{entry.wins}</span>
                      </td>
                      <td className="px-4 py-4 text-center">
                        <span className="bg-yellow-600/20 text-yellow-400 px-2 py-1 rounded font-semibold">{entry.draws}</span>
                      </td>
                      <td className="px-4 py-4 text-center">
                        <span className="bg-red-600/20 text-red-400 px-2 py-1 rounded font-semibold">{entry.losses}</span>
                      </td>
                      <td className="px-4 py-4 text-center text-gray-300">{entry.setsFor}</td>
                      <td className="px-4 py-4 text-center text-gray-300">{entry.setsAgainst}</td>
                      <td className={`px-4 py-4 text-center font-bold ${entry.setDiff > 0 ? 'text-green-400' : entry.setDiff < 0 ? 'text-red-400' : 'text-gray-400'}`}>
                        {entry.setDiff > 0 ? '+' : ''}{entry.setDiff}
                      </td>
                      <td className="px-4 py-4 text-center text-gray-300 font-medium">{entry.winRate}%</td>
                      <td className="px-6 py-4 text-center">
                        <div className="text-xl font-bold text-green-400">{entry.points}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Cards */}
          <div className="md:hidden space-y-3">
            {leaderboard.map((entry, i) => (
              <div
                key={entry.userId}
                className={`bg-gradient-to-r from-gray-900 to-gray-950 border border-gray-800 rounded-xl p-5 hover:border-green-500/50 transition ${
                  i < 3 ? 'border-yellow-600/30' : ''
                }`}
              >
                <div className="flex items-start justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <div className="text-2xl">{rankEmoji(i)}</div>
                    <div>
                      <div className="font-bold text-white">{playerName(entry)}</div>
                      <div className="text-xs text-gray-500">{entry.matches} matches</div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-2xl font-bold text-green-400">{entry.points}</div>
                    <div className="text-xs text-gray-400">points</div>
                  </div>
                </div>
                <div className="grid grid-cols-5 gap-2 text-xs text-center">
                  <div>
                    <div className="text-green-400 font-bold">{entry.wins}</div>
                    <div className="text-gray-500 mt-1">W</div>
                  </div>
                  <div>
                    <div className="text-yellow-400 font-bold">{entry.draws}</div>
                    <div className="text-gray-500 mt-1">D</div>
                  </div>
                  <div>
                    <div className="text-red-400 font-bold">{entry.losses}</div>
                    <div className="text-gray-500 mt-1">L</div>
                  </div>
                  <div>
                    <div className="text-gray-300 font-bold">{entry.setDiff > 0 ? '+' : ''}{entry.setDiff}</div>
                    <div className="text-gray-500 mt-1">SD</div>
                  </div>
                  <div>
                    <div className="text-gray-300 font-bold">{entry.winRate}%</div>
                    <div className="text-gray-500 mt-1">Win%</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recent Results Section */}
      <div>
        <h2 className="text-2xl font-bold text-white mb-6">⚡ Latest Matches</h2>
        {matches.length === 0 ? (
          <p className="text-gray-400 bg-gray-900/50 rounded-lg p-6 text-center">No matches recorded yet</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {matches.map(match => {
              const t1Won = match.team1_sets > match.team2_sets;
              const t2Won = match.team2_sets > match.team1_sets;
              const isDraw = match.team1_sets === match.team2_sets;
              const matchDate = new Date(match.created_at);
              const isToday = matchDate.toDateString() === new Date().toDateString();

              return (
                <div
                  key={match.id}
                  className="bg-gradient-to-br from-gray-900 to-gray-950 border border-gray-800 hover:border-green-500/30 rounded-xl p-5 transition-all hover:shadow-lg hover:shadow-green-500/10 cursor-pointer"
                >
                  <div className="space-y-3">
                    {/* Scores */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex-1 text-right">
                        <div className={`font-semibold text-sm ${t1Won ? 'text-green-400' : isDraw ? 'text-yellow-400' : 'text-gray-500'}`}>
                          {match.team1_player1} & {match.team1_player2}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className={`text-2xl font-black ${t1Won ? 'text-green-400' : isDraw ? 'text-yellow-400' : 'text-gray-500'}`}>
                          {match.team1_sets}
                        </div>
                        <div className="text-gray-600">—</div>
                        <div className={`text-2xl font-black ${t2Won ? 'text-green-400' : isDraw ? 'text-yellow-400' : 'text-gray-500'}`}>
                          {match.team2_sets}
                        </div>
                      </div>
                      <div className="flex-1">
                        <div className={`font-semibold text-sm ${t2Won ? 'text-green-400' : isDraw ? 'text-yellow-400' : 'text-gray-500'}`}>
                          {match.team2_player1} & {match.team2_player2}
                        </div>
                      </div>
                    </div>

                    {/* Meta */}
                    <div className="text-xs text-gray-500 border-t border-gray-700/30 pt-3">
                      <div>{isToday ? 'Today' : matchDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</div>
                      <div>by {match.recorded_by}</div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* CTA Section */}
      {leaderboard.length > 0 && (
        <div className="text-center bg-gradient-to-r from-green-600/20 to-blue-600/20 border border-green-600/30 rounded-xl p-8">
          <p className="text-gray-300 text-lg mb-4">
            🎯 Keep the competition going! Record new matches to update the leaderboard.
          </p>
          <Link
            href="/matches/new"
            className="inline-block px-8 py-3 bg-gradient-to-r from-green-600 to-green-500 hover:from-green-500 hover:to-green-400 text-white font-bold rounded-lg transition-all transform hover:scale-105 shadow-lg hover:shadow-green-500/50"
          >
            📊 Record a Match
          </Link>
        </div>
      )}
    </div>
  );
}
