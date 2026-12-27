import React, { useState } from 'react';
import { Sparkles, Send, ShieldCheck } from 'lucide-react';
import { askMatchAI } from '../api.js';

const SUGGESTIONS = [
  'What is the current score and run rate?',
  'Who is the top scorer right now?',
  'What happened on the last wicket?',
  'Who has the best bowling figures?',
  'Who won the toss?',
];

export default function AskAITab({ matchId }) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState([
    {
      id: 'welcome',
      question: null,
      answer:
        'Ask me anything about this live match — runs, wickets, run rate, batter or bowler stats. I answer strictly from verified backend match data.',
    },
  ]);

  async function submitQuestion(qText) {
    const cleaned = qText.trim();
    if (!cleaned || loading) return;

    setLoading(true);
    setQuestion('');
    const entryId = `${Date.now()}-${Math.random()}`;
    setHistory((prev) => [
      ...prev,
      { id: entryId, question: cleaned, answer: null },
    ]);

    try {
      const res = await askMatchAI(matchId, cleaned);
      setHistory((prev) =>
        prev.map((item) =>
          item.id === entryId ? { ...item, answer: res.answer } : item
        )
      );
    } catch (err) {
      setHistory((prev) =>
        prev.map((item) =>
          item.id === entryId
            ? { ...item, answer: `Error: ${err.message}`, isError: true }
            : item
        )
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3">
      {/* Grounding banner */}
      <div className="flex items-start gap-2.5 rounded-2xl border border-violet-500/30 bg-violet-950/20 p-3">
        <ShieldCheck className="h-4 w-4 shrink-0 text-violet-300 mt-0.5" />
        <div>
          <h2 className="text-xs font-bold text-violet-200">
            Grounded Match AI (Anti-Hallucination)
          </h2>
          <p className="mt-0.5 text-[11px] text-slate-300/80">
            Answers use ONLY live computed stats from PostgreSQL. Out-of-scope
            questions return a strict fallback instead of guessing.
          </p>
        </div>
      </div>

      {/* Suggestion chips */}
      <div className="flex flex-wrap gap-1.5">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            disabled={loading}
            onClick={() => submitQuestion(s)}
            className="rounded-full border border-slate-700 bg-slate-900/90 px-2.5 py-1 text-[11px] text-slate-300 hover:border-violet-400/60 hover:text-white transition disabled:opacity-50"
          >
            {s}
          </button>
        ))}
      </div>

      {/* Q&A feed */}
      <div className="space-y-2.5 max-h-[360px] overflow-y-auto pr-0.5">
        {history.map((item) => (
          <div key={item.id} className="space-y-1.5 animate-slide-in">
            {item.question && (
              <div className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-emerald-500/20 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-50">
                  {item.question}
                </div>
              </div>
            )}

            <div className="flex items-start gap-2">
              <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-violet-500/20 text-violet-300 border border-violet-500/30 mt-0.5">
                <Sparkles className="h-3.5 w-3.5" />
              </div>
              <div
                className={`max-w-[88%] rounded-2xl rounded-tl-sm border px-3 py-2 text-xs leading-relaxed ${
                  item.isError
                    ? 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                    : 'border-slate-700/80 bg-[#101c2b] text-slate-100'
                }`}
              >
                {item.answer === null ? (
                  <span className="inline-flex items-center gap-1 text-slate-400">
                    Checking live match stats
                    <span className="animate-pulse">...</span>
                  </span>
                ) : (
                  item.answer
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Input form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitQuestion(question);
        }}
        className="flex items-center gap-2 pt-1"
      >
        <input
          type="text"
          maxLength={300}
          placeholder="Ask about score, batters, bowlers..."
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs text-white placeholder-slate-500 focus:border-violet-400 focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-500 text-white transition hover:bg-violet-400 active:scale-95 disabled:opacity-40"
          title="Ask AI"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
