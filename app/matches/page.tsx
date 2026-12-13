import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { loginUrl } from '@/lib/redirect';
import { getDb } from '@/lib/db';
import MatchActions from '@/components/MatchActions';
import { getMatchPlayerIds, listMatchesPage, parsePagination } from '@/lib/matches';

const PAGE_SIZE = 20;

interface Match {
  id: number;
  team1_player1: string;
  team1_player2: string;
  team2_player1: string;
  team2_player2: string;
  team1_sets: number;
  team2_sets: number;
  created_at: string;
  created_by: number;
  recorded_by: string;
}

// SQLite CURRENT_TIMESTAMP is UTC without a zone ("2026-12-13 10:00:00").
function formatDate(value: string): string {
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)
    ? `${value.replace(' ', 'T')}Z`
    : value;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export default async function MatchHistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { page: rawPage } = await searchParams;
  const parsed = parsePagination(typeof rawPage === 'string' ? rawPage : null, null);
  // An invalid ?page= in the address bar shows the first page instead of an error.
  const page = parsed.ok ? parsed.pagination.page : 1;

  const session = await getSession();
  if (!session) redirect(loginUrl(page > 1 ? `/matches?page=${page}` : '/matches'));

  const db = await getDb();
  const result = await listMatchesPage(db, { page, pageSize: PAGE_SIZE });
  const matches = result.matches as unknown as Match[];
  // Only the user who recorded a match may edit or delete it.
  const ownMatchIds = matches.filter((m) => Number(m.created_by) === session.userId).map((m) => m.id);
  const playerIds = await getMatchPlayerIds(db, ownMatchIds);
  const totalPages = Math.max(1, Math.ceil(result.total / PAGE_SIZE));
  const hasPrevious = page > 1;
  const hasNext = page < totalPages;
  const previousPage = Math.min(page - 1, totalPages);

  const navClass = 'px-4 py-2 rounded-lg text-sm font-medium transition-colors';
  const enabledClass = `${navClass} bg-gray-800 hover:bg-gray-700 text-white border border-gray-700`;
  const disabledClass = `${navClass} bg-gray-900 text-gray-600 border border-gray-800 cursor-not-allowed`;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl font-bold text-white">Match history</h1>
          <p className="text-gray-400 text-sm mt-1">
            {result.total} {result.total === 1 ? 'match' : 'matches'} recorded, newest first
          </p>
        </div>
        <Link
          href="/matches/new"
          className="px-4 py-2 rounded-lg text-sm font-medium bg-green-600 hover:bg-green-500 text-white transition-colors"
        >
          + Record a match
        </Link>
      </div>

      {matches.length === 0 ? (
        <div className="border-2 border-dashed border-gray-700 rounded-xl p-12 text-center">
          {result.total === 0 ? (
            <>
              <h2 className="text-xl font-semibold text-white mb-2">No matches recorded yet</h2>
              <p className="text-gray-400">Recorded matches will show up here.</p>
            </>
          ) : (
            <>
              <h2 className="text-xl font-semibold text-white mb-2">No matches on this page</h2>
              <Link href={`/matches?page=${totalPages}`} className="text-green-400 hover:text-green-300">
                Go to the last page
              </Link>
            </>
          )}
        </div>
      ) : (
        <ul className="space-y-3">
          {matches.map((match) => {
            const team1Won = match.team1_sets > match.team2_sets;
            const team2Won = match.team2_sets > match.team1_sets;
            return (
              <li key={match.id} className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="flex-1 flex items-center justify-between gap-4">
                    <div className={`flex-1 text-right font-semibold ${team1Won ? 'text-green-400' : 'text-gray-300'}`}>
                      {match.team1_player1} &amp; {match.team1_player2}
                    </div>
                    <div className="shrink-0 text-2xl font-black text-white tabular-nums">
                      {match.team1_sets} – {match.team2_sets}
                    </div>
                    <div className={`flex-1 font-semibold ${team2Won ? 'text-green-400' : 'text-gray-300'}`}>
                      {match.team2_player1} &amp; {match.team2_player2}
                    </div>
                  </div>
                  <div className="sm:text-right sm:w-36 shrink-0">
                    <div className="text-sm text-gray-300">{formatDate(match.created_at)}</div>
                    <div className="text-xs text-gray-500">by {match.recorded_by}</div>
                  </div>
                </div>
                {Number(match.created_by) === session.userId && (
                  <MatchActions
                    matchId={match.id}
                    players={
                      playerIds.get(match.id) ??
                      // Legacy match without links: names only, resolved on save.
                      [match.team1_player1, match.team1_player2, match.team2_player1, match.team2_player2].map(
                        (username) => ({ id: null, username })
                      )
                    }
                    team1Sets={match.team1_sets}
                    team2Sets={match.team2_sets}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}

      <nav className="flex items-center justify-between" aria-label="Match history pages">
        {hasPrevious ? (
          <Link href={`/matches?page=${previousPage}`} className={enabledClass}>
            ← Previous
          </Link>
        ) : (
          <span className={disabledClass} aria-disabled="true">← Previous</span>
        )}
        <span className="text-sm text-gray-400">
          Page {page} of {totalPages}
        </span>
        {hasNext ? (
          <Link href={`/matches?page=${page + 1}`} className={enabledClass}>
            Next →
          </Link>
        ) : (
          <span className={disabledClass} aria-disabled="true">Next →</span>
        )}
      </nav>
    </div>
  );
}
