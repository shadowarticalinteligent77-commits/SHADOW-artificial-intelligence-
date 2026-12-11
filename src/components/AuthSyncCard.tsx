import { useState, type FormEvent } from 'react';
import { RefreshCw, LogOut, Database, Cloud } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import type { SqliteDiagnostics } from '../core/syncProtocol';

interface AuthSyncCardProps {
  sqliteDiagnostics: SqliteDiagnostics;
  supabaseConfigured: boolean;
  user: User | null;
  isOnline: boolean;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  syncError: string | null;
  onSignIn: (email: string, password: string) => Promise<void>;
  onSignUp: (email: string, password: string, displayName: string) => Promise<string | null>;
  onSignOut: () => Promise<void>;
  onSyncNow: () => Promise<void>;
}

export function AuthSyncCard({
  sqliteDiagnostics,
  supabaseConfigured,
  user,
  isOnline,
  isSyncing,
  lastSyncedAt,
  syncError,
  onSignIn,
  onSignUp,
  onSignOut,
  onSyncNow,
}: AuthSyncCardProps) {
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthMessage(null);

    if (!email.trim() || !password) {
      setAuthError('Enter your email and password.');
      return;
    }
    if (password.length < 6) {
      setAuthError('Password must be at least 6 characters.');
      return;
    }

    setAuthBusy(true);
    try {
      if (authMode === 'login') {
        await onSignIn(email, password);
        setPassword('');
      } else {
        const notice = await onSignUp(email, password, displayName);
        setPassword('');
        if (notice) {
          setAuthMode('login');
          setAuthMessage(notice);
        }
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {/* Local SQLite Diagnostics */}
      <div className="bg-[#0a0a0f] border border-white/10 rounded-2xl p-5 space-y-3">
        <div className="flex items-center gap-2 text-zinc-100">
          <Database className="w-4 h-4 text-red-500" aria-hidden="true" />
          <h3 className="font-display text-base font-semibold">
            Local Offline Storage (SQLite)
          </h3>
        </div>
        <p className="text-xs text-zinc-400 font-mono-tabular">
          Engine: {sqliteDiagnostics.engine} ·{' '}
          {sqliteDiagnostics.ready ? 'Ready' : 'Initializing'}
        </p>
        <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
          <div className="p-3 rounded-xl bg-[#07070b] border border-white/10">
            <span className="text-zinc-400 block">Conversations</span>
            <span className="font-mono-tabular text-sm font-semibold text-zinc-100 mt-0.5 block">
              {sqliteDiagnostics.conversationsCount}
            </span>
          </div>
          <div className="p-3 rounded-xl bg-[#07070b] border border-white/10">
            <span className="text-zinc-400 block">Messages</span>
            <span className="font-mono-tabular text-sm font-semibold text-zinc-100 mt-0.5 block">
              {sqliteDiagnostics.messagesCount}
            </span>
          </div>
          <div className="p-3 rounded-xl bg-[#07070b] border border-white/10">
            <span className="text-zinc-400 block">Memories</span>
            <span className="font-mono-tabular text-sm font-semibold text-zinc-100 mt-0.5 block">
              {sqliteDiagnostics.memoriesCount}
            </span>
          </div>
          <div className="p-3 rounded-xl bg-[#07070b] border border-white/10">
            <span className="text-zinc-400 block">Pending Cloud Sync</span>
            <span className="font-mono-tabular text-sm font-semibold text-zinc-100 mt-0.5 block">
              {sqliteDiagnostics.unsyncedCount}
            </span>
          </div>
        </div>
        <p className="text-xs text-zinc-400 leading-relaxed">
          All conversations, memories, and preferences write to local SQLite first so SHADOW AI
          continues working completely offline.
        </p>
      </div>

      {/* Supabase Auth & Cloud Sync */}
      <div className="bg-[#0a0a0f] border border-white/10 rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-zinc-100">
            <Cloud className="w-4 h-4 text-red-500" aria-hidden="true" />
            <h3 className="font-display text-base font-semibold">
              Supabase Account & Cloud Sync
            </h3>
          </div>
          <span className="text-xs text-zinc-400 font-mono-tabular">
            {!supabaseConfigured
              ? 'Not Configured'
              : user
                ? 'Signed In'
                : 'Signed Out'}
          </span>
        </div>

        {!supabaseConfigured ? (
          <div className="space-y-2 text-xs text-zinc-400 leading-relaxed">
            <p className="text-red-400">
              Supabase credentials are not configured on the server yet.
            </p>
            <p>
              Add <span className="font-mono-tabular text-zinc-200">SUPABASE_URL</span> and{' '}
              <span className="font-mono-tabular text-zinc-200">SUPABASE_ANON_KEY</span> in
              Settings &gt; Secrets (or server <span className="font-mono-tabular">.env</span>) and
              run the SQL migration in your Supabase SQL Editor. Never add your service-role key.
            </p>
          </div>
        ) : user ? (
          <div className="space-y-3">
            <div className="p-3 rounded-xl bg-[#07070b] border border-white/10 text-xs space-y-1">
              <p className="text-zinc-200 font-medium">{user.email}</p>
              <p className="text-zinc-400 font-mono-tabular">
                {lastSyncedAt
                  ? `Last synced ${new Date(lastSyncedAt).toLocaleTimeString()}`
                  : 'Not synced in this session yet'}
              </p>
            </div>

            {syncError && (
              <p role="alert" className="text-xs text-red-400">
                {syncError}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onSyncNow}
                disabled={isSyncing || !isOnline}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-red-700 hover:bg-red-600 disabled:opacity-50 text-white text-sm font-medium transition-colors flex items-center gap-2"
              >
                <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>{isSyncing ? 'Syncing...' : 'Sync Now'}</span>
              </button>

              <button
                type="button"
                onClick={onSignOut}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-sm font-medium text-zinc-200 transition-colors flex items-center gap-2"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="flex items-center gap-1 bg-[#07070b] p-1 rounded-lg border border-white/10 w-fit">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setAuthError(null);
                }}
                className={`min-h-[34px] px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                  authMode === 'login' ? 'bg-red-700 text-white' : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('signup');
                  setAuthError(null);
                }}
                className={`min-h-[34px] px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                  authMode === 'signup' ? 'bg-red-700 text-white' : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                Create Account
              </button>
            </div>

            {authMode === 'signup' && (
              <div>
                <label htmlFor="auth-display-name" className="sr-only">
                  Display name
                </label>
                <input
                  id="auth-display-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Operator name (optional)"
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#07070b] border border-white/15 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-red-500"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="sr-only">
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email address"
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#07070b] border border-white/15 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-red-500"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="sr-only">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password (min 6 characters)"
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#07070b] border border-white/15 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-red-500"
              />
            </div>

            {authError && (
              <p role="alert" className="text-xs text-red-400">
                {authError}
              </p>
            )}
            {authMessage && (
              <p className="text-xs text-zinc-300">{authMessage}</p>
            )}

            <button
              type="submit"
              disabled={authBusy || !isOnline}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-red-700 hover:bg-red-600 disabled:opacity-50 text-white text-sm font-medium transition-colors"
            >
              {authBusy
                ? 'Authenticating...'
                : authMode === 'login'
                  ? 'Sign In to Supabase'
                  : 'Create Supabase Account'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
