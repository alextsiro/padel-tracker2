'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import KeepNextLink from '@/components/KeepNextLink';
import { safeNextPath } from '@/lib/redirect';

export default function RegisterPage() {
  const router = useRouter();
  const [form, setForm] = useState({ username: '', email: '', password: '', confirm: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);

  // Password strength indicator
  const getPasswordStrength = (pwd: string) => {
    let strength = 0;
    if (pwd.length >= 6) strength++;
    if (pwd.length >= 10) strength++;
    if (/[A-Z]/.test(pwd)) strength++;
    if (/[0-9]/.test(pwd)) strength++;
    if (/[!@#$%^&*]/.test(pwd)) strength++;
    return strength;
  };

  const pwdStrength = getPasswordStrength(form.password);
  const strengthLabel = ['Weak', 'Fair', 'Good', 'Strong', 'Very Strong'][pwdStrength - 1] || 'None';
  const strengthColor = ['bg-red-500', 'bg-orange-500', 'bg-yellow-500', 'bg-green-500', 'bg-green-600'][pwdStrength - 1] || 'bg-gray-500';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (form.password !== form.confirm) {
      setError('❌ Passwords do not match');
      return;
    }

    if (form.password.length < 6) {
      setError('❌ Password must be at least 6 characters');
      return;
    }

    if (!agreeTerms) {
      setError('❌ You must agree to the terms');
      return;
    }

    setLoading(true);
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: form.username, email: form.email, password: form.password }),
    });

    const data = await res.json();
    setLoading(false);

    if (!res.ok) {
      setError(data.error);
    } else {
      // A visitor who came from /login?next=... goes on to that page.
      const next = safeNextPath(new URLSearchParams(window.location.search).get('next'));
      router.push(next ?? '/dashboard');
      router.refresh();
    }
  };

  return (
    <div className="flex items-center justify-center min-h-screen py-12">
      <div className="w-full max-w-md px-4">
        {/* Card */}
        <div className="bg-gradient-to-br from-gray-900 to-gray-950 border border-gray-800 rounded-2xl p-8 shadow-2xl">
          {/* Header */}
          <div className="text-center mb-8">
            <div className="text-5xl mb-3">🎾</div>
            <h1 className="text-3xl font-bold text-white">Join the Game</h1>
            <p className="text-gray-400 mt-2">Get started for free in under 2 minutes</p>
          </div>

          {/* Error Alert */}
          {error && (
            <div className="mb-4 p-4 bg-red-900/20 border border-red-700/50 rounded-lg text-red-300 text-sm animate-pulse">
              {error}
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Username Field */}
            <div>
              <label className="block text-sm font-semibold text-gray-200 mb-2">
                Your Padel Name
              </label>
              <input
                type="text"
                required
                value={form.username}
                onChange={e => setForm({ ...form, username: e.target.value })}
                className="w-full px-4 py-3 bg-gray-800/50 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-green-500 focus:ring-2 focus:ring-green-500/20 transition"
                placeholder="e.g. padel_king"
              />
              <p className="text-xs text-gray-500 mt-1">This is your player name on the leaderboard</p>
            </div>

            {/* Email Field */}
            <div>
              <label className="block text-sm font-semibold text-gray-200 mb-2">Email Address</label>
              <input
                type="email"
                required
                value={form.email}
                onChange={e => setForm({ ...form, email: e.target.value })}
                className="w-full px-4 py-3 bg-gray-800/50 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-green-500 focus:ring-2 focus:ring-green-500/20 transition"
                placeholder="you@example.com"
              />
              <p className="text-xs text-gray-500 mt-1">We&apos;ll never share your email</p>
            </div>

            {/* Password Field with Strength Meter */}
            <div>
              <label className="block text-sm font-semibold text-gray-200 mb-2">Password</label>
              <div className="relative mb-2">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={form.password}
                  onChange={e => setForm({ ...form, password: e.target.value })}
                  className="w-full px-4 py-3 bg-gray-800/50 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-green-500 focus:ring-2 focus:ring-green-500/20 transition pr-10"
                  placeholder="••••••••"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-300 transition"
                >
                  {showPassword ? '👁️' : '👁️‍🗨️'}
                </button>
              </div>
              
              {/* Password Strength Indicator */}
              {form.password && (
                <div className="space-y-2">
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map(i => (
                      <div
                        key={i}
                        className={`flex-1 h-1 rounded-full transition ${
                          i <= pwdStrength ? strengthColor : 'bg-gray-700'
                        }`}
                      />
                    ))}
                  </div>
                  <p className="text-xs text-gray-400">
                    Strength: <span className={strengthColor.replace('bg-', 'text-')}>{strengthLabel}</span>
                  </p>
                </div>
              )}
            </div>

            {/* Confirm Password Field */}
            <div>
              <label className="block text-sm font-semibold text-gray-200 mb-2">Confirm Password</label>
              <div className="relative">
                <input
                  type={showConfirm ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={form.confirm}
                  onChange={e => setForm({ ...form, confirm: e.target.value })}
                  className="w-full px-4 py-3 bg-gray-800/50 border border-gray-700 rounded-lg text-white placeholder-gray-500 focus:outline-none focus:border-green-500 focus:ring-2 focus:ring-green-500/20 transition pr-10"
                  placeholder="••••••••"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm(!showConfirm)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-300 transition"
                >
                  {showConfirm ? '👁️' : '👁️‍🗨️'}
                </button>
              </div>
              
              {/* Match Status */}
              {form.confirm && (
                <p className="text-xs mt-1">
                  {form.password === form.confirm ? (
                    <span className="text-green-400">✓ Passwords match</span>
                  ) : (
                    <span className="text-red-400">✗ Passwords don&apos;t match</span>
                  )}
                </p>
              )}
            </div>

            {/* Terms Checkbox */}
            <div className="flex items-start gap-3">
              <input
                type="checkbox"
                id="terms"
                checked={agreeTerms}
                onChange={e => setAgreeTerms(e.target.checked)}
                className="w-4 h-4 mt-1 bg-gray-800 border border-gray-700 rounded cursor-pointer checked:bg-green-600 checked:border-green-600"
              />
              <label htmlFor="terms" className="text-xs text-gray-400 cursor-pointer hover:text-gray-300 transition leading-relaxed">
                I agree to the{' '}
                <Link href="#" className="text-green-400 hover:text-green-300">
                  Terms of Service
                </Link>
                {' '}and{' '}
                <Link href="#" className="text-green-400 hover:text-green-300">
                  Privacy Policy
                </Link>
              </label>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={loading || !agreeTerms || form.password !== form.confirm}
              className="w-full py-3 bg-gradient-to-r from-green-600 to-green-500 hover:from-green-500 hover:to-green-400 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-lg transition-all transform hover:scale-105 mt-4 shadow-lg hover:shadow-green-500/50"
            >
              {loading ? '⏳ Creating account...' : '🚀 Create Free Account'}
            </button>
          </form>

          {/* Sign In Link */}
          <p className="text-center text-gray-400 mt-6 text-sm">
            Already a player?{' '}
            <KeepNextLink href="/login" className="text-green-400 hover:text-green-300 font-bold transition">
              Sign in here
            </KeepNextLink>
          </p>
        </div>

        {/* Footer */}
        <p className="text-center text-gray-500 text-xs mt-6">
          🔒 Your password is encrypted • No credit card required
        </p>
      </div>
    </div>
  );
}
