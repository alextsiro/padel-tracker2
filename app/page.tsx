import Link from 'next/link';
import { getSession } from '@/lib/auth';
import { redirect } from 'next/navigation';

export default async function HomePage() {
  const session = await getSession();
  if (session) redirect('/dashboard');

  return (
    <div className="flex flex-col items-center justify-center min-h-screen text-center gap-12 py-20">
      {/* Animated Hero Section */}
      <style>{`
        @keyframes bounce-gentle {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-10px); }
        }
        .animate-bounce-gentle {
          animation: bounce-gentle 3s ease-in-out infinite;
        }
        @keyframes glow {
          0%, 100% { text-shadow: 0 0 10px rgba(74, 222, 128, 0.5); }
          50% { text-shadow: 0 0 20px rgba(74, 222, 128, 0.8); }
        }
        .animate-glow {
          animation: glow 2s ease-in-out infinite;
        }
      `}</style>
      
      <div className="animate-bounce-gentle">
        <div className="text-9xl mb-6">🎾</div>
      </div>

      <div className="max-w-2xl">
        <h1 className="text-6xl font-bold text-white mb-4">
          Padel <span className="text-green-400 animate-glow">Tracker</span>
        </h1>
        <p className="text-gray-400 text-2xl mb-2">
          Master Your Game. Own Your Stats.
        </p>
        <p className="text-gray-500 text-lg max-w-xl mx-auto">
          Track match results, climb the leaderboard, and dominate your padel group. Real-time stats, competitive rankings, and pure bragging rights.
        </p>
      </div>

      {/* CTA Buttons with Enhanced Styling */}
      <div className="flex gap-4 flex-wrap justify-center">
        <Link
          href="/register"
          className="px-8 py-4 bg-gradient-to-r from-green-600 to-green-500 hover:from-green-500 hover:to-green-400 text-white font-bold rounded-xl transition-all text-lg shadow-lg hover:shadow-green-500/50 hover:shadow-2xl transform hover:scale-105"
        >
          🚀 Start Free
        </Link>
        <Link
          href="/login"
          className="px-8 py-4 bg-gray-800 hover:bg-gray-700 text-white font-semibold rounded-xl transition-all text-lg border-2 border-gray-700 hover:border-gray-600 transform hover:scale-105"
        >
          Already have an account?
        </Link>
      </div>

      {/* Features Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-8 w-full max-w-4xl">
        {[
          { icon: '🏆', label: 'Track Wins', desc: 'Record every victory' },
          { icon: '📊', label: 'Live Leaderboard', desc: 'Real-time rankings' },
          { icon: '⚡', label: 'Match History', desc: 'Full game analytics' },
        ].map(f => (
          <div key={f.label} className="bg-gradient-to-br from-gray-800 to-gray-900 border border-gray-700 hover:border-green-500/50 rounded-xl p-6 transform hover:scale-105 transition-all hover:shadow-lg hover:shadow-green-500/20 cursor-pointer">
            <div className="text-5xl mb-3">{f.icon}</div>
            <div className="text-white font-bold text-lg">{f.label}</div>
            <div className="text-gray-400 text-sm mt-1">{f.desc}</div>
          </div>
        ))}
      </div>

      {/* Social Proof / Stats Section */}
      <div className="bg-gray-800/50 border border-gray-700 rounded-xl p-8 max-w-2xl mt-8 backdrop-blur">
        <div className="grid grid-cols-3 gap-4">
          <div>
            <div className="text-3xl font-bold text-green-400">1000+</div>
            <div className="text-gray-400 text-sm">Matches Tracked</div>
          </div>
          <div>
            <div className="text-3xl font-bold text-green-400">500+</div>
            <div className="text-gray-400 text-sm">Active Players</div>
          </div>
          <div>
            <div className="text-3xl font-bold text-green-400">100%</div>
            <div className="text-gray-400 text-sm">Free to Use</div>
          </div>
        </div>
      </div>

      {/* FAQ Teaser */}
      <div className="mt-8 text-center">
        <p className="text-gray-400 mb-4">No credit card required • Instant setup • Play immediately</p>
      </div>
    </div>
  );
}

