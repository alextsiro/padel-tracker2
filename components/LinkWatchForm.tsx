'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  approveFailure,
  cleanLinkCode,
  isCompleteLinkCode,
  LINK_CODE_LENGTH,
  LINK_MESSAGES,
  linkCodeHint,
} from '@/lib/link-code';
import { loginUrl } from '@/lib/redirect';

/** The code field and confirm button of the /link page. */
export default function LinkWatchForm() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [linked, setLinked] = useState(false);

  const complete = isCompleteLinkCode(code);
  const hint = linkCodeHint(code);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!complete) {
      setError(LINK_MESSAGES.invalid);
      return;
    }
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/device/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_code: code }),
      });
      if (res.ok) {
        setLinked(true);
        return;
      }
      const failure = approveFailure(res.status, res.headers.get('Retry-After'));
      if (failure.kind === 'login') {
        router.push(loginUrl('/link'));
        return;
      }
      setError(failure.message);
    } catch {
      setError(LINK_MESSAGES.failed);
    } finally {
      setLoading(false);
    }
  };

  const linkAnother = () => {
    setCode('');
    setError('');
    setLinked(false);
  };

  if (linked) {
    return (
      <div className="bg-gradient-to-br from-gray-900 to-gray-950 border border-green-700/50 rounded-2xl p-6 sm:p-8 shadow-2xl text-center" role="status">
        <div className="text-5xl mb-3">✅</div>
        <h1 className="text-2xl sm:text-3xl font-bold text-white">Your watch is linked</h1>
        <p className="text-gray-400 mt-3">
          Go back to your watch. It finishes signing in by itself within a few seconds.
        </p>
        <div className="mt-8 flex flex-col gap-3">
          <Link
            href="/dashboard"
            className="block w-full py-3 bg-gradient-to-r from-green-600 to-green-500 hover:from-green-500 hover:to-green-400 text-white font-bold rounded-lg transition-all"
          >
            Back to dashboard
          </Link>
          <button
            type="button"
            onClick={linkAnother}
            className="w-full py-3 bg-gray-800 hover:bg-gray-700 border border-gray-700 text-white font-semibold rounded-lg transition-colors"
          >
            Link another watch
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-gradient-to-br from-gray-900 to-gray-950 border border-gray-800 rounded-2xl p-6 sm:p-8 shadow-2xl">
      <div className="text-center mb-6">
        <div className="text-5xl mb-3">⌚</div>
        <h1 className="text-2xl sm:text-3xl font-bold text-white">Link a watch</h1>
        <p className="text-gray-400 mt-2">
          Enter the {LINK_CODE_LENGTH}-character code shown on your watch.
        </p>
      </div>

      {error && (
        <div role="alert" className="mb-4 p-4 bg-red-900/20 border border-red-700/50 rounded-lg text-red-300 text-sm">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        <div>
          <label htmlFor="link-code" className="block text-sm font-semibold text-gray-200 mb-2">
            Pairing code
          </label>
          <input
            id="link-code"
            name="code"
            type="text"
            value={code}
            onChange={e => {
              setCode(cleanLinkCode(e.target.value));
              if (error) setError('');
            }}
            inputMode="text"
            autoCapitalize="characters"
            autoComplete="one-time-code"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
            placeholder="ABC234"
            aria-invalid={error || hint ? true : undefined}
            aria-describedby={hint ? 'link-code-hint' : undefined}
            className="w-full px-4 py-4 bg-gray-800/50 border border-gray-700 rounded-lg text-white text-center text-3xl font-mono tracking-[0.4em] uppercase placeholder-gray-600 focus:outline-none focus:border-green-500 focus:ring-2 focus:ring-green-500/20 transition"
          />
          {hint && (
            <p id="link-code-hint" className="mt-2 text-sm text-amber-300">
              {hint}
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={loading || !complete}
          className="w-full py-3 bg-gradient-to-r from-green-600 to-green-500 hover:from-green-500 hover:to-green-400 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-lg transition-all shadow-lg"
        >
          {loading ? 'Linking…' : 'Link watch'}
        </button>
      </form>
    </div>
  );
}
