import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { loginUrl } from '@/lib/redirect';
import { getDb } from '@/lib/db';
import { findUserById } from '@/lib/players';
import { getPlayerProfile, parsePlayerId } from '@/lib/stats';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }> };

const GENERIC_TITLE = 'Player | Padel Tracker';

// The player's name is only put in the title for a signed-in visitor and a
// known user; everyone else gets the same generic title, so the title never
// reveals whether an id exists.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const session = await getSession();
  if (!session) return { title: GENERIC_TITLE };
  const id = parsePlayerId((await params).id);
  if (id === null || id <= 0) return { title: GENERIC_TITLE };
  const user = await findUserById(await getDb(), id);
  return { title: user ? `${user.username} | Padel Tracker` : GENERIC_TITLE };
}

// Needs a session, like /dashboard and the API behind it: ids are sequential,
// so a public page would let anyone list every account's username and
// matches. Malformed ids, unknown ids and the synthetic negative ids of legacy
// name-only players all show 404.
export default async function PlayerPage({ params }: Props) {
  const { id: rawId } = await params;
  const session = await getSession();
  if (!session) redirect(loginUrl(`/players/${rawId}`));

  const id = parsePlayerId(rawId);
  if (id === null) notFound();

  const db = await getDb();
  const profile = await getPlayerProfile(db, id);
  if (!profile) notFound();

  const { player, stats, recent_matches: matches, most_frequent_partner: topPartner, partners } = profile;

  const statTiles = [
    { label: 'Played', value: stats.matches_played, className: 'text-white' },
    { label: 'Wins', value: stats.wins, className: 'text-green-400' },
    { label: 'Draws', value: stats.draws, className: 'text-yellow-400' },
    { label: 'Losses', value: stats.losses, className: 'text-red-400' },
    {
      label: 'Set diff',
      value: `${stats.set_difference > 0 ? '+' : ''}${stats.set_difference}`,
      className: 'text-purple-400',
    },
    { label: 'Win %', value: `${Math.round(stats.win_percentage)}%`, className: 'text-gray-200' },
    { label: 'Points', value: stats.points, className: 'text-green-400' },
  ];

  // Users link to their profile. Legacy name-only partners (from unlinked
  // legacy matches) have synthetic negative ids that are not lasting
  // references, so they have no profile and are shown as text.
  const partnerName = (p: { user_id: number; username: string }, className: string, hover: string) =>
    p.user_id > 0 ? (
      <Link href={`/players/${p.user_id}`} className={`${className} ${hover}`}>
        {p.username}
      </Link>
    ) : (
      <span className={className}>{p.username}</span>
    );

  const resultStyle = {
    win: 'text-green-400',
    draw: 'text-yellow-400',
    loss: 'text-red-400',
  } as const;

  return (
    <div className="space-y-10">
      <div className="bg-gradient-to-r from-green-600/20 to-blue-600/20 border border-green-600/30 rounded-2xl p-8">
        <Link href="/scoreboard" className="text-sm text-gray-400 hover:text-white">
          ← Leaderboard
        </Link>
        <h1 className="text-4xl font-bold text-white mt-3 break-words">{player.username}</h1>
        {player.is_guest && <p className="text-gray-400 mt-2">Guest player</p>}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {statTiles.map((tile) => (
          <div key={tile.label} className="bg-gray-900 border border-gray-800 rounded-xl p-4 text-center">
            <div className={`text-2xl font-bold ${tile.className}`}>{tile.value}</div>
            <div className="text-xs text-gray-500 mt-1">{tile.label}</div>
          </div>
        ))}
      </div>

      <div>
        <h2 className="text-2xl font-bold text-white mb-4">Partners</h2>
        {partners.length === 0 ? (
          <p className="text-gray-400 bg-gray-900/50 rounded-lg p-6 text-center">No partners yet</p>
        ) : (
          <div className="space-y-3">
            {topPartner && (
              <p className="text-gray-300">
                Most frequent partner:{' '}
                {partnerName(topPartner, 'font-semibold text-green-400', 'hover:underline')}{' '}
                ({topPartner.matches_played} {topPartner.matches_played === 1 ? 'match' : 'matches'})
              </p>
            )}
            <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-800/50 text-gray-400 text-xs uppercase tracking-wider">
                    <th className="text-left px-4 py-3">Partner</th>
                    <th className="text-center px-3 py-3">Played</th>
                    <th className="text-center px-3 py-3">W</th>
                    <th className="text-center px-3 py-3">D</th>
                    <th className="text-center px-3 py-3">L</th>
                    <th className="text-center px-3 py-3">Win %</th>
                  </tr>
                </thead>
                <tbody>
                  {partners.map((p) => (
                    <tr key={p.user_id} className="border-t border-gray-800">
                      <td className="px-4 py-3">
                        {partnerName(p, 'font-semibold text-white', 'hover:text-green-400')}
                      </td>
                      <td className="px-3 py-3 text-center text-gray-300">{p.matches_played}</td>
                      <td className="px-3 py-3 text-center text-green-400">{p.wins}</td>
                      <td className="px-3 py-3 text-center text-yellow-400">{p.draws}</td>
                      <td className="px-3 py-3 text-center text-red-400">{p.losses}</td>
                      <td className="px-3 py-3 text-center text-gray-300">{Math.round(p.win_percentage)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      <div>
        <h2 className="text-2xl font-bold text-white mb-4">Recent matches</h2>
        {matches.length === 0 ? (
          <p className="text-gray-400 bg-gray-900/50 rounded-lg p-6 text-center">No matches recorded yet</p>
        ) : (
          <div className="space-y-3">
            {matches.map((m) => (
              <div
                key={m.match_id}
                className="bg-gray-900 border border-gray-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4"
              >
                <div className={`text-sm font-bold uppercase w-14 ${resultStyle[m.result]}`}>{m.result}</div>
                <div className="flex-1 text-sm text-gray-300">
                  <span className={m.team === 1 ? 'text-white font-semibold' : ''}>
                    {m.team1_player1} & {m.team1_player2}
                  </span>
                  <span className="mx-2 font-bold text-white">
                    {m.team1_sets} – {m.team2_sets}
                  </span>
                  <span className={m.team === 2 ? 'text-white font-semibold' : ''}>
                    {m.team2_player1} & {m.team2_player2}
                  </span>
                </div>
                <div className="text-xs text-gray-500">
                  {new Date(m.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
