'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, useEffect, useRef } from 'react';
import { handleMenuKey } from '@/lib/menu-keys';

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<{ username: string } | null>(null);
  const [loading, setLoading] = useState(true);
  // The phone menu is open only on the page where it was opened, so it closes
  // by itself when the user navigates, without an effect that resets state.
  const [menuOpenOn, setMenuOpenOn] = useState<string | null>(null);
  const menuOpen = menuOpenOn !== null && menuOpenOn === pathname;
  const closeMenu = () => setMenuOpenOn(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    fetch('/api/me')
      .then(r => r.json())
      .then(d => { setUser(d.user); setLoading(false); });
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    // Escape closes the menu and returns focus to the Menu button, so focus
    // is not lost to <body> when the focused menu link is removed.
    const onKey = (e: KeyboardEvent) => {
      handleMenuKey(e.key, () => setMenuOpenOn(null), menuButtonRef.current);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const handleLogout = async () => {
    closeMenu();
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    router.push('/');
    router.refresh();
  };

  const linkClass = (path: string) =>
    `px-3 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
      pathname === path
        ? 'bg-green-600 text-white'
        : 'text-gray-300 hover:text-white hover:bg-gray-800'
    }`;

  // Logged-out links sit in the top bar at every width, so they get narrower
  // padding on phones to fit a 360px screen next to the logo.
  const guestLinkClass = (path: string) => linkClass(path).replace('px-3', 'px-2 sm:px-3');

  // The same links as the desktop row, stacked full width in the phone menu.
  const menuLinkClass = (path: string) => `block ${linkClass(path)}`;

  const userLinks = [
    { href: '/dashboard', label: 'Dashboard' },
    { href: '/matches', label: 'Matches' },
    { href: '/matches/new', label: '+ Match' },
    { href: '/scoreboard', label: 'Scoreboard' },
  ];

  return (
    <nav className="border-b border-gray-800 bg-gray-900/80 backdrop-blur-sm sticky top-0 z-50">
      <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between">
        {/* Below sm the logo and gaps shrink so the logged-out links fit a 360px screen. */}
        <Link href="/" className="min-w-0 flex items-center gap-1.5 sm:gap-2 font-bold text-lg sm:text-xl text-white">
          <span className="text-2xl sm:text-3xl">🎾</span>
          <span className="leading-tight">Padel Tracker</span>
        </Link>

        <div className="shrink-0 flex items-center gap-1 sm:gap-2">
          {!loading && (
            <>
              {user ? (
                <>
                  {/* The full row needs about 700px, so phones and narrow tablets get a menu button instead. */}
                  <div className="hidden lg:flex items-center gap-2">
                    {userLinks.map(l => (
                      <Link key={l.href} href={l.href} className={linkClass(l.href)}>{l.label}</Link>
                    ))}
                    <div className="flex items-center gap-3 ml-2 pl-3 border-l border-gray-700">
                      <span className="flex items-center gap-1 text-sm text-gray-400" title={user.username}>
                        👤 <span className="max-w-40 truncate text-white font-medium">{user.username}</span>
                      </span>
                      <button
                        onClick={handleLogout}
                        className="px-3 py-2 rounded-lg text-sm font-medium text-gray-400 hover:text-white hover:bg-gray-800 transition-colors"
                      >
                        Logout
                      </button>
                    </div>
                  </div>
                  <button
                    ref={menuButtonRef}
                    type="button"
                    onClick={() => setMenuOpenOn(menuOpen ? null : pathname)}
                    aria-expanded={menuOpen}
                    aria-controls="mobile-nav-menu"
                    aria-label={menuOpen ? 'Close menu' : 'Open menu'}
                    className="lg:hidden px-3 py-2 rounded-lg text-sm font-medium text-gray-300 hover:text-white hover:bg-gray-800 transition-colors"
                  >
                    <span aria-hidden="true" className="text-lg leading-none">{menuOpen ? '✕' : '☰'}</span>
                    <span className="ml-2">Menu</span>
                  </button>
                </>
              ) : (
                <>
                  <Link href="/scoreboard" className={guestLinkClass('/scoreboard')}>Scoreboard</Link>
                  <Link href="/login" className={guestLinkClass('/login')}>Login</Link>
                  <Link
                    href="/register"
                    className="px-3 sm:px-4 py-2 rounded-lg whitespace-nowrap text-sm font-medium bg-green-600 hover:bg-green-500 text-white transition-colors"
                  >
                    Sign Up
                  </Link>
                </>
              )}
            </>
          )}
        </div>
      </div>

      {user && menuOpen && (
        <div id="mobile-nav-menu" className="lg:hidden border-t border-gray-800 bg-gray-900">
          <div className="max-w-5xl mx-auto px-4 py-3 flex flex-col gap-1">
            {userLinks.map(l => (
              <Link key={l.href} href={l.href} onClick={closeMenu} className={menuLinkClass(l.href)}>{l.label}</Link>
            ))}
            <div className="mt-2 pt-3 border-t border-gray-800 flex items-center justify-between gap-3">
              <span className="min-w-0 truncate text-sm text-gray-400">
                👤 <span className="text-white font-medium">{user.username}</span>
              </span>
              <button
                onClick={handleLogout}
                className="shrink-0 px-3 py-2 rounded-lg text-sm font-medium text-gray-400 hover:text-white hover:bg-gray-800 transition-colors"
              >
                Logout
              </button>
            </div>
          </div>
        </div>
      )}
    </nav>
  );
}
