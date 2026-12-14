import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Page not found | Padel Tracker',
};

// Shown for unknown URLs and for every notFound() call (for example an unknown
// player id on /players/[id]). It renders inside app/layout.tsx, so it gets the
// navbar and the dark `bg-gray-950 text-white` body instead of Next.js's
// built-in 404, which follows the device's colour scheme (#176).
// The home page sends signed-in visitors on to /dashboard, so one link back
// works for everyone.
export default function NotFound() {
  return (
    <div className="flex flex-col items-center text-center gap-6 py-20">
      <div className="text-7xl" aria-hidden="true">
        🎾
      </div>
      <div>
        <p className="text-green-400 font-semibold tracking-wider">404</p>
        <h1 className="text-4xl font-bold text-white mt-2">Page not found</h1>
        <p className="text-gray-400 mt-3 max-w-md">
          This page is out of bounds. It may have moved, or the link may be wrong.
        </p>
      </div>
      <Link
        href="/"
        className="px-6 py-3 bg-green-600 hover:bg-green-500 text-white font-semibold rounded-xl transition-colors"
      >
        Back to Padel Tracker
      </Link>
    </div>
  );
}
