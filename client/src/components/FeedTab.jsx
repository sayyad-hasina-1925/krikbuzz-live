import React from 'react';
import { Sparkles, Activity } from 'lucide-react';

function getOutcomeBadge(ball) {
  if (ball.is_wicket) {
    return {
      label: 'W',
      sub: 'OUT',
      classes:
        'bg-gradient-to-br from-rose-500 to-red-700 text-white border-rose-400/60 shadow-lg shadow-rose-950/60',
    };
  }
  if (ball.is_extra) {
    return {
      label: `+${ball.runs}`,
      sub: 'EXT',
      classes:
        'bg-gradient-to-br from-amber-500/30 to-amber-600/20 text-amber-300 border-amber-500/50',
    };
  }
  if (ball.runs === 6) {
    return {
      label: '6',
      sub: 'SIX',
      classes:
        'bg-gradient-to-br from-amber-300 to-orange-500 text-slate-950 border-amber-200 shadow-lg shadow-amber-950/50',
    };
  }
  if (ball.runs === 4) {
    return {
      label: '4',
      sub: 'FOUR',
      classes:
        'bg-gradient-to-br from-emerald-400 to-teal-500 text-slate-950 border-emerald-200 shadow-lg shadow-emerald-950/50',
    };
  }
  if (ball.runs === 0) {
    return {
      label: '•',
      sub: 'DOT',
      classes: 'bg-slate-800/90 text-slate-400 border-slate-700',
    };
  }
  return {
    label: String(ball.runs),
    sub: ball.runs === 1 ? 'RUN' : 'RUNS',
    classes: 'bg-sky-500/15 text-sky-200 border-sky-500/35',
  };
}

export default function FeedTab({ balls }) {
  const ordered = [...balls].reverse();

  if (ordered.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 px-6 py-16 text-center">
        <Activity className="h-8 w-8 text-emerald-400/70 mb-3 animate-pulse" />
        <p className="text-sm font-semibold text-slate-200">
          Waiting for live deliveries...
        </p>
        <p className="mt-1 text-xs text-slate-500">
          New balls stream automatically every 4 seconds via WebSocket, or sign
          in as Admin and tap <span className="text-emerald-400">+ Bowl</span>.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between px-1">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
          Live Ball-by-Ball
        </h2>
        <span className="font-mono text-[10px] text-slate-500">
          {ordered.length} deliveries
        </span>
      </div>

      {ordered.map((ball) => {
        const badge = getOutcomeBadge(ball);
        const isBigMoment = ball.is_wicket || ball.runs === 4 || ball.runs === 6;

        return (
          <article
            key={ball.seq}
            className={`animate-slide-in rounded-2xl border p-3 transition ${
              ball.is_wicket
                ? 'border-rose-500/40 bg-rose-950/20'
                : ball.runs === 6
                  ? 'border-amber-500/35 bg-amber-950/15'
                  : ball.runs === 4
                    ? 'border-emerald-500/35 bg-emerald-950/15'
                    : 'border-slate-800/90 bg-[#0e1926]'
            }`}
          >
            <div className="flex items-start gap-3">
              {/* Outcome badge */}
              <div
                className={`flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl border leading-none ${badge.classes}`}
              >
                <span className="font-mono text-base font-extrabold">
                  {badge.label}
                </span>
                <span className="mt-0.5 text-[8px] font-bold tracking-wider opacity-85">
                  {badge.sub}
                </span>
              </div>

              {/* Delivery details */}
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-200">
                      {ball.over_num}.{ball.ball_in_over}
                    </span>
                    <span className="truncate text-xs font-semibold text-slate-200">
                      {ball.bowler}{' '}
                      <span className="font-normal text-slate-500">to</span>{' '}
                      {ball.batter}
                    </span>
                  </div>

                  {ball.aiEnhanced && (
                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-violet-500/15 border border-violet-500/30 px-1.5 py-0.5 text-[9px] font-bold text-violet-300">
                      <Sparkles className="h-2.5 w-2.5" />
                      AI
                    </span>
                  )}
                </div>

                <p
                  className={`mt-1.5 text-xs leading-relaxed ${
                    isBigMoment ? 'text-slate-100 font-medium' : 'text-slate-300'
                  }`}
                >
                  {ball.commentary}
                </p>

                <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-500">
                  <span>
                    Inn {ball.innings} · Seq #{ball.seq}
                  </span>
                  {ball.is_extra && (
                    <span className="text-amber-400 font-semibold">
                      Extra delivery (re-bowl)
                    </span>
                  )}
                </div>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
