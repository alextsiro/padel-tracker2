import { getSession } from '@/lib/auth';
import { loginUrl } from '@/lib/redirect';
import { redirect } from 'next/navigation';
import { getDb } from '@/lib/db';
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

export default async function DashboardPage() {
  const session = await getSession();
  if (!session) redirect(loginUrl('/dashboard'));

  const db = await getDb();

  const { rows: recentMatches } = await db.execute(`
    SELECT m.*, u.username as recorded_by
    FROM matches m
    JOIN users u ON m.created_by = u.id
    ORDER BY m.created_at DESC
    LIMIT 10
  `) as unknown as { rows: Match[] };

  const totalMatchesResult = await db.execute('SELECT COUNT(*) as count FROM matches');
  const totalMatches = totalMatchesResult.rows[0].count as number;
  const totalUsersResult = await db.execute('SELECT COUNT(*) as count FROM users');
  const totalUsers = totalUsersResult.rows[0].count as number;

  // Calculate time until next match suggestion
  const getTimeGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return '☀️ Good morning';
    if (hour < 18) return '🌤️ Good afternoon';
    return '🌙 Good evening';
  };

  return (
    <div className="space-y-8">
      {/* Welcome Section */}
      <div className="bg-gradient-to-r from-green-600/20 to-blue-600/20 border border-green-600/30 rounded-2xl p-8">
        <h1 className="text-4xl font-bold text-white">
          {getTimeGreeting()}, <span className="text-green-400">{session.username}</span>! 🎾
        </h1>
        <p className="text-gray-300 mt-2 text-lg">Let&apos;s make some memories on the court today</p>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Total Matches */}
        <div className="bg-gradient-to-br from-green-900/30 to-green-900/10 border border-green-600/30 rounded-xl p-6 hover:border-green-500/50 transition">
          <div className="flex items-start justify-between">
            <div>
              <div className="text-4xl font-bold text-green-400">{totalMatches}</div>
              <div className="text-gray-400 text-sm mt-2">Matches Recorded</div>
            </div>
            <div className="text-4xl">📊</div>
          </div>
          <p className="text-xs text-gray-500 mt-4">Keep competing to add more!</p>
        </div>

        {/* Total Players */}
        <div className="bg-gradient-to-br from-blue-900/30 to-blue-900/10 border border-blue-600/30 rounded-xl p-6 hover:border-blue-500/50 transition">
          <div className="flex items-start justify-between">
            <div>
              <div className="text-4xl font-bold text-blue-400">{totalUsers}</div>
              <div className="text-gray-400 text-sm mt-2">Active Players</div>
            </div>
            <div className="text-4xl">👥</div>
          </div>
          <p className="text-xs text-gray-500 mt-4">Growing community</p>
        </div>

        {/* Quick Link to Leaderboard */}
        <div className="bg-gradient-to-br from-purple-900/30 to-purple-900/10 border border-purple-600/30 rounded-xl p-6 hover:border-purple-500/50 transition">
          <div className="flex items-start justify-between">
            <div>
              <div className="text-gray-300 font-semibold mb-2">View Rankings</div>
              <div className="text-sm text-gray-400">See where you stand</div>
            </div>
            <div className="text-4xl">🏆</div>
          </div>
          <Link
            href="/scoreboard"
            className="text-xs text-purple-400 hover:text-purple-300 mt-3 inline-block font-medium transition"
          >
            Go to Scoreboard →
          </Link>
        </div>
      </div>

      {/* Quick Action CTA */}
      <div className="flex gap-3 flex-wrap">
        <Link
          href="/matches/new"
          className="px-8 py-4 bg-gradient-to-r from-green-600 to-green-500 hover:from-green-500 hover:to-green-400 text-white font-bold rounded-xl transition-all transform hover:scale-105 shadow-lg hover:shadow-green-500/50 flex items-center gap-2"
        >
          <span>⚡ Record a New Match</span>
        </Link>
        <Link
          href="/scoreboard"
          className="px-8 py-4 bg-gray-800 hover:bg-gray-700 text-white font-semibold rounded-xl transition-all border-2 border-gray-700 hover:border-gray-600"
        >
          📊 View Scoreboard
        </Link>
        <Link
          href="/link"
          className="px-8 py-4 bg-gray-800 hover:bg-gray-700 text-white font-semibold rounded-xl transition-all border-2 border-gray-700 hover:border-gray-600"
        >
          ⌚ Link a watch
        </Link>
      </div>

      {/* Recent Matches Section */}
      <div>
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-2xl font-bold text-white">Latest Matches</h2>
          {recentMatches.length > 0 && (
            <Link href="/matches" className="text-green-400 hover:text-green-300 text-sm font-medium transition">
              View all →
            </Link>
          )}
        </div>

        {recentMatches.length === 0 ? (
          <div className="bg-gradient-to-br from-gray-900 to-gray-950 border-2 border-dashed border-gray-700 rounded-xl p-12 text-center">
            <div className="text-6xl mb-4">🎾</div>
            <h3 className="text-xl font-semibold text-white mb-2">No matches recorded yet</h3>
            <p className="text-gray-400 mb-6">Be the first to start tracking matches in your group!</p>
            <Link
              href="/matches/new"
              className="inline-block px-6 py-3 bg-green-600 hover:bg-green-500 text-white font-semibold rounded-lg transition-colors"
            >
              Record Your First Match
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {recentMatches.map(match => {
              const team1Won = match.team1_sets > match.team2_sets;
              const team2Won = match.team2_sets > match.team1_sets;
              const draw = match.team1_sets === match.team2_sets;
              const matchDate = new Date(match.created_at);
              const now = new Date();
              const isToday = matchDate.toDateString() === now.toDateString();
              const isYesterday = matchDate.toDateString() === new Date(now.getTime() - 86400000).toDateString();

              let dateLabel = matchDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
              if (isToday) dateLabel = 'Today';
              if (isYesterday) dateLabel = 'Yesterday';

              return (
                <Link
                  key={match.id}
                  href="/scoreboard"
                  className="bg-gradient-to-r from-gray-900 to-gray-950 border border-gray-800 hover:border-green-500/50 rounded-xl p-5 flex items-center justify-between transition-all hover:shadow-lg hover:shadow-green-500/10 cursor-pointer group"
                >
                  {/* Teams and Sets */}
                  <div className="flex-1 flex items-center justify-between gap-6">
                    {/* Team 1 */}
                    <div className="flex-1 text-right">
                      <div className={`font-bold text-lg ${team1Won ? 'text-green-400' : draw ? 'text-gray-300' : 'text-gray-500'}`}>
                        {match.team1_player1} & {match.team1_player2}
                      </div>
                    </div>

                    {/* Sets */}
                    <div className="flex items-center gap-4 shrink-0">
                      <div className={`text-3xl font-black ${team1Won ? 'text-green-400' : team2Won ? 'text-gray-400' : 'text-gray-300'}`}>
                        {match.team1_sets}
                      </div>
                      <div className="text-gray-600 text-2xl">—</div>
                      <div className={`text-3xl font-black ${team2Won ? 'text-green-400' : team1Won ? 'text-gray-400' : 'text-gray-300'}`}>
                        {match.team2_sets}
                      </div>
                    </div>

                    {/* Team 2 */}
                    <div className="flex-1">
                      <div className={`font-bold text-lg ${team2Won ? 'text-green-400' : draw ? 'text-gray-300' : 'text-gray-500'}`}>
                        {match.team2_player1} & {match.team2_player2}
                      </div>
                    </div>
                  </div>

                  {/* Meta Info */}
                  <div className="text-right shrink-0 ml-6 group-hover:text-gray-300 transition">
                    <div className="text-sm font-medium text-gray-300">{dateLabel}</div>
                    <div className="text-xs text-gray-500 mt-1">by {match.recorded_by}</div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>

      {/* Motivational CTA */}
      {recentMatches.length > 0 && (
        <div className="bg-gradient-to-r from-yellow-600/20 to-orange-600/20 border border-yellow-600/30 rounded-xl p-6 text-center">
          <p className="text-gray-300">
            ⚡ You&apos;ve recorded <span className="font-bold text-yellow-400">{totalMatches}</span> matches! Keep the momentum going.
          </p>
          <Link
            href="/matches/new"
            className="mt-3 inline-block text-yellow-400 hover:text-yellow-300 font-semibold transition"
          >
            Record another match →
          </Link>
        </div>
      )}
    </div>
  );
}
