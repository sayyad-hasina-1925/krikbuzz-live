import React, { useState } from 'react';
import { Trophy, Target, CheckCircle2, Clock, AlertCircle } from 'lucide-react';
import { submitPrediction } from '../api.js';

const BUCKET_OPTIONS = [
  { id: '0-5', label: '0–5', desc: 'Quiet over' },
  { id: '6-10', label: '6–10', desc: 'Steady over' },
  { id: '11+', label: '11+', desc: 'Big over!' },
];

export default function PredictTab({
  matchId,
  currentInnings,
  nextOverNum,
  user,
  myPredictions,
  leaderboard,
  onPredictionSaved,
}) {
  const [submitting, setSubmitting] = useState(null);
  const [statusMsg, setStatusMsg] = useState(null); // { type: 'success'|'error', text }

  const existingForNextOver = myPredictions.find(
    (p) =>
      Number(p.innings) === Number(currentInnings) &&
      Number(p.over_num) === Number(nextOverNum)
  );

  async function handlePredict(bucket) {
    if (!user) {
      setStatusMsg({
        type: 'error',
        text: 'Please sign in above (or tap Fan Demo) to lock in a prediction.',
      });
      return;
    }

    setSubmitting(bucket);
    setStatusMsg(null);
    try {
      const res = await submitPrediction(matchId, {
        innings: currentInnings,
        over: nextOverNum,
        bucket,
      });
      setStatusMsg({
        type: 'success',
        text: `Locked in "${bucket}" for Over ${nextOverNum}! Settled automatically after ball ${nextOverNum}.6.`,
      });
      onPredictionSaved(res.prediction);
    } catch (err) {
      setStatusMsg({ type: 'error', text: err.message });
    } finally {
      setSubmitting(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* Prediction Card */}
      <section className="rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-[#0f222c] to-[#0c1622] p-4 shadow-lg">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
              <Target className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">
                Predict Over {nextOverNum} Runs
              </h2>
              <p className="text-[11px] text-slate-400">
                Innings {currentInnings} · Exact{' '}
                <span className="text-emerald-300 font-semibold">+10</span> ·
                Adjacent{' '}
                <span className="text-amber-300 font-semibold">+3</span>
              </p>
            </div>
          </div>
          <span className="rounded-full bg-slate-900 border border-slate-700 px-2.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
            OPEN
          </span>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2">
          {BUCKET_OPTIONS.map((opt) => {
            const isPicked = existingForNextOver?.bucket === opt.id;
            const disabled =
              Boolean(existingForNextOver) || Boolean(submitting);

            return (
              <button
                key={opt.id}
                type="button"
                disabled={disabled}
                onClick={() => handlePredict(opt.id)}
                className={`flex flex-col items-center justify-center rounded-xl border px-2 py-3.5 transition active:scale-95 ${
                  isPicked
                    ? 'border-emerald-400 bg-emerald-500/25 text-white ring-1 ring-emerald-400/50'
                    : disabled
                      ? 'border-slate-800 bg-slate-900/60 text-slate-500 cursor-not-allowed'
                      : 'border-slate-700 bg-slate-900/90 text-slate-100 hover:border-emerald-500/70 hover:bg-emerald-500/10'
                }`}
              >
                <span className="font-mono text-lg font-extrabold">
                  {submitting === opt.id ? '...' : opt.label}
                </span>
                <span className="mt-0.5 text-[10px] text-slate-400">
                  {isPicked ? 'Locked in' : opt.desc}
                </span>
              </button>
            );
          })}
        </div>

        {statusMsg && (
          <div
            className={`mt-3 flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
              statusMsg.type === 'success'
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                : 'border-rose-500/40 bg-rose-500/15 text-rose-200'
            }`}
          >
            {statusMsg.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            )}
            <span>{statusMsg.text}</span>
          </div>
        )}
      </section>

      {/* My Recent Predictions */}
      {user && myPredictions.length > 0 && (
        <section className="rounded-2xl border border-slate-800 bg-[#0d1824] p-3.5">
          <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-400">
            Your Predictions
          </h3>
          <div className="space-y-1.5">
            {myPredictions.slice(0, 6).map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-slate-900/60 px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold text-slate-300">
                    Inn {p.innings} · Ov {p.over_num}
                  </span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                    {p.bucket}
                  </span>
                </div>

                {p.points_awarded === null || p.points_awarded === undefined ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-300">
                    <Clock className="h-3 w-3" /> Pending
                  </span>
                ) : (
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                      p.points_awarded >= 10
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : p.points_awarded > 0
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    +{p.points_awarded} pts
                  </span>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Live Leaderboard */}
      <section className="rounded-2xl border border-slate-800 bg-[#0d1824] p-3.5">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Trophy className="h-4 w-4 text-amber-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Live Leaderboard
            </h3>
          </div>
          <span className="text-[10px] text-slate-500">Top predictors</span>
        </div>

        {leaderboard.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-500">
            No players yet. Predict an over to claim #1!
          </p>
        ) : (
          <div className="space-y-1.5">
            {leaderboard.map((entry, idx) => {
              const isMe = user && Number(user.id) === Number(entry.id);
              const rankColors =
                idx === 0
                  ? 'bg-amber-400 text-slate-950'
                  : idx === 1
                    ? 'bg-slate-300 text-slate-950'
                    : idx === 2
                      ? 'bg-amber-700 text-amber-50'
                      : 'bg-slate-800 text-slate-300';

              return (
                <div
                  key={entry.id}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs ${
                    isMe
                      ? 'border-emerald-500/50 bg-emerald-500/10'
                      : 'border-slate-800/80 bg-slate-900/50'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-extrabold ${rankColors}`}
                    >
                      {idx + 1}
                    </span>
                    <span className="truncate font-semibold text-slate-100">
                      {entry.name}
                      {isMe && (
                        <span className="ml-1.5 text-[10px] text-emerald-400">
                          (You)
                        </span>
                      )}
                    </span>
                  </div>
                  <span className="font-mono font-bold text-amber-300">
                    {entry.points} pts
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
