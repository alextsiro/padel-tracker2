'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, useEffect } from 'react';

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<{ username: string } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/me')
      .then(r => r.json())
      .then(d => { setUser(d.user); setLoading(false); });
  }, [pathname]);

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    router.push('/');
    router.refresh();
  };

  const linkClass = (path: string) =>
    `px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
      pathname === path
        ? 'bg-green-600 text-white'
        : 'text-gray-300 hover:text-white hover:bg-gray-800'
    }`;

  return (
    <nav className="border-b border-gray-800 bg-gray-900/80 backdrop-blur-sm sticky top-0 z-50">
      <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2 font-bold text-xl text-white">
          <span className="text-3xl">🎾</span>
          <span>Padel Tracker</span>
        </Link>

        <div className="flex items-center gap-2">
          {!loading && (
            <>
              {user ? (
                <>
                  <Link href="/dashboard" className={linkClass('/dashboard')}>Dashboard</Link>
                  <Link href="/matches" className={linkClass('/matches')}>Matches</Link>
                  <Link href="/matches/new" className={linkClass('/matches/new')}>+ Match</Link>
                  <Link href="/scoreboard" className={linkClass('/scoreboard')}>Scoreboard</Link>
                  <div className="flex items-center gap-3 ml-2 pl-3 border-l border-gray-700">
                    <span className="text-sm text-gray-400">
                      👤 <span className="text-white font-medium">{user.username}</span>
                    </span>
                    <button
                      onClick={handleLogout}
                      className="px-3 py-2 rounded-lg text-sm font-medium text-gray-400 hover:text-white hover:bg-gray-800 transition-colors"
                    >
                      Logout
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <Link href="/scoreboard" className={linkClass('/scoreboard')}>Scoreboard</Link>
                  <Link href="/login" className={linkClass('/login')}>Login</Link>
                  <Link
                    href="/register"
                    className="px-4 py-2 rounded-lg text-sm font-medium bg-green-600 hover:bg-green-500 text-white transition-colors"
                  >
                    Sign Up
                  </Link>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </nav>
  );
}
