import React from 'react';
import { Wifi, WifiOff, RefreshCw, Plus, Radio } from 'lucide-react';

function getBallChipStyle(ball) {
  if (ball.is_wicket) {
    return 'bg-rose-500/20 text-rose-300 border-rose-500/50';
  }
  if (ball.is_extra) {
    return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
  }
  if (ball.runs === 6) {
    return 'bg-amber-400 text-slate-950 border-amber-300 font-extrabold';
  }
  if (ball.runs === 4) {
    return 'bg-emerald-500 text-slate-950 border-emerald-300 font-extrabold';
  }
  if (ball.runs === 0) {
    return 'bg-slate-800 text-slate-400 border-slate-700';
  }
  return 'bg-sky-500/20 text-sky-200 border-sky-500/40';
}

function getBallChipLabel(ball) {
  if (ball.is_wicket) return 'W';
  if (ball.is_extra) return `${ball.runs}ex`;
  if (ball.runs === 0) return '•';
  return String(ball.runs);
}

export default function HeaderScorecard({
  match,
  scorecard,
  wsStatus,
  onReconnect,
  user,
  onAdminBowl,
  bowling,
}) {
  const battingTeam =
    match.current_innings === 1 ? match.team_a : match.team_b;
  const bowlingTeam =
    match.current_innings === 1 ? match.team_b : match.team_a;

  const isLive = wsStatus === 'connected';
  const isReconnecting = wsStatus === 'connecting';

  return (
    <header className="floodlight-header sticky top-0 z-30 border-b border-slate-800/90 px-4 pt-3 pb-3">
      {/* Top bar: Brand + Connection Badge + Admin + Bowl */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-400 to-teal-600 shadow-lg shadow-emerald-950/60">
            <Radio className="h-4 w-4 text-slate-950" strokeWidth={2.5} />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-extrabold tracking-tight text-white">
                KRIKBUZZ
              </span>
              <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-rose-400 border border-rose-500/30">
                {match.status || 'LIVE'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {user?.role === 'admin' && (
            <button
              type="button"
              onClick={onAdminBowl}
              disabled={bowling || match.status === 'COMPLETED'}
              className="inline-flex items-center gap-1 rounded-full bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 shadow shadow-emerald-900/50 transition hover:bg-emerald-400 active:scale-95 disabled:opacity-50"
              title="Simulate next ball immediately (Admin)"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={3} />
              {bowling ? 'Bowling...' : 'Bowl'}
            </button>
          )}

          <button
            type="button"
            onClick={onReconnect}
            title="WebSocket connection status (tap to reconnect)"
            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-[10px] font-bold uppercase tracking-wide transition ${
              isLive
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : isReconnecting
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                  : 'border-rose-500/40 bg-rose-500/15 text-rose-300'
            }`}
          >
            {isLive ? (
              <>
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse-dot" />
                <Wifi className="h-3 w-3" />
                Live
              </>
            ) : isReconnecting ? (
              <>
                <RefreshCw className="h-3 w-3 animate-spin" />
                Sync
              </>
            ) : (
              <>
                <WifiOff className="h-3 w-3" />
                Off
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main Scorecard */}
      <div className="mt-3 flex items-end justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span className="font-semibold text-white">{battingTeam}</span>
            <span className="text-slate-600">vs</span>
            <span>{bowlingTeam}</span>
            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
              INN {match.current_innings}
            </span>
          </div>

          <div className="mt-1 flex items-baseline gap-2.5">
            <span className="font-mono text-3xl font-extrabold tracking-tight text-white">
              {scorecard.totalRuns}/{scorecard.wickets}
            </span>
            <span className="font-mono text-sm font-semibold text-emerald-300">
              ({scorecard.overs} ov)
            </span>
          </div>
        </div>

        <div className="text-right">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Run Rate
          </div>
          <div className="font-mono text-lg font-bold text-slate-100">
            {scorecard.runRate}
          </div>
        </div>
      </div>

      {/* Recent Balls Ticker */}
      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-800/70 pt-2">
        <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          This spell
        </span>
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {scorecard.recentBalls.length === 0 ? (
            <span className="text-[11px] text-slate-500">
              Waiting for first delivery...
            </span>
          ) : (
            scorecard.recentBalls.map((ball) => (
              <span
                key={ball.seq}
                title={`Over ${ball.over_num}.${ball.ball_in_over}: ${ball.batter} vs ${ball.bowler}`}
                className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded-full border px-1 font-mono text-[10px] font-bold ${getBallChipStyle(
                  ball
                )}`}
              >
                {getBallChipLabel(ball)}
              </span>
            ))
          )}
        </div>
      </div>
    </header>
  );
}
