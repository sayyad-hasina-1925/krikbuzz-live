import React, { useState } from 'react';
import { LogOut, Trophy, UserCircle2, ShieldCheck, ChevronDown, ChevronUp } from 'lucide-react';
import { loginUser, signupUser } from '../api.js';

export default function AuthBar({ user, onAuthSuccess, onLogout }) {
  const [expanded, setExpanded] = useState(false);
  const [mode, setMode] = useState('login'); // 'login' | 'signup'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('fan');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleDemoLogin(demoEmail, demoPassword) {
    setError('');
    setEmail(demoEmail);
    setPassword(demoPassword);
    setMode('login');
    setLoading(true);
    try {
      const res = await loginUser({ email: demoEmail, password: demoPassword });
      onAuthSuccess(res.token, res.user);
      setExpanded(false);
    } catch (err) {
      setError(err.message);
      setExpanded(true);
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await loginUser({ email, password })
          : await signupUser({ name, email, password, role });
      onAuthSuccess(res.token, res.user);
      setExpanded(false);
      setPassword('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  if (user) {
    return (
      <div className="flex items-center justify-between border-b border-slate-800/80 bg-[#0a131e]/95 px-4 py-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-[11px] font-bold text-emerald-300 border border-emerald-500/30">
            {(user.name || 'U').slice(0, 1).toUpperCase()}
          </div>
          <span className="truncate font-semibold text-slate-100">
            {user.name}
          </span>
          <span
            className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
              user.role === 'admin'
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
            }`}
          >
            {user.role === 'admin' && <ShieldCheck className="h-2.5 w-2.5" />}
            {user.role}
          </span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-300">
            <Trophy className="h-3 w-3" />
            {user.points ?? 0}
          </span>
          <button
            type="button"
            onClick={onLogout}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white transition"
            title="Log out"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="border-b border-slate-800/80 bg-[#0a131e]/95 px-4 py-2">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300 hover:text-emerald-200 transition"
        >
          <UserCircle2 className="h-4 w-4" />
          Sign in / Join
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={loading}
            onClick={() => handleDemoLogin('fan@krikbuzz.live', 'Fan@123')}
            className="rounded-full border border-sky-500/40 bg-sky-500/15 px-2.5 py-0.5 text-[10px] font-bold text-sky-300 hover:bg-sky-500/25 transition disabled:opacity-50"
          >
            Fan Demo
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => handleDemoLogin('admin@krikbuzz.live', 'Admin@123')}
            className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-bold text-amber-300 hover:bg-amber-500/25 transition disabled:opacity-50"
          >
            Admin Demo
          </button>
        </div>
      </div>

      {expanded && (
        <form
          onSubmit={handleSubmit}
          className="mt-2.5 space-y-2 rounded-xl border border-slate-800 bg-slate-900/80 p-3 animate-slide-in"
        >
          <div className="flex gap-1 rounded-lg bg-slate-950 p-0.5 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`flex-1 rounded-md py-1 transition ${
                mode === 'login'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setError('');
              }}
              className={`flex-1 rounded-md py-1 transition ${
                mode === 'signup'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign Up
            </button>
          </div>

          {mode === 'signup' && (
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                required
                placeholder="Your name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="col-span-2 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              <select
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
              >
                <option value="fan">Fan</option>
                <option value="admin">Admin</option>
              </select>
            </div>
          )}

          <input
            type="email"
            required
            placeholder="Email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
          />

          <input
            type="password"
            required
            placeholder="Password (min 6 chars)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
          />

          {error && (
            <p className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-[11px] text-rose-300">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-emerald-500 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 transition disabled:opacity-50"
          >
            {loading
              ? 'Please wait...'
              : mode === 'login'
                ? 'Log In to Stadium'
                : 'Create Fan Account'}
          </button>
        </form>
      )}
    </div>
  );
}
