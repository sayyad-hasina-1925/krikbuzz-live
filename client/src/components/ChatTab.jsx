import React, { useState, useRef, useEffect } from 'react';
import { Send, ShieldAlert, Timer, MessageCircle } from 'lucide-react';
import { sendChatMessage } from '../api.js';

function formatTime(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export default function ChatTab({ matchId, messages, user }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [errorState, setErrorState] = useState(null); // { status, message }
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  async function handleSend(e) {
    e.preventDefault();
    const cleaned = text.trim();
    if (!cleaned) return;

    if (!user) {
      setErrorState({
        status: 401,
        message: 'Sign in above (or tap Fan Demo) to join the live chat.',
      });
      return;
    }

    setSending(true);
    setErrorState(null);
    try {
      await sendChatMessage(matchId, cleaned);
      setText('');
    } catch (err) {
      setErrorState({
        status: err.status || 500,
        message: err.message,
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex flex-col h-[calc(100vh-250px)] min-h-[380px] rounded-2xl border border-slate-800 bg-[#0d1824] overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-800 px-3.5 py-2.5 bg-slate-900/60">
        <div className="flex items-center gap-2">
          <MessageCircle className="h-4 w-4 text-emerald-400" />
          <span className="text-xs font-bold uppercase tracking-wider text-slate-200">
            Fan Chat
          </span>
        </div>
        <span className="text-[10px] text-slate-400">
          AI moderated · 5 msgs / 10s
        </span>
      </div>

      {/* Messages Stream */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2.5">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center text-xs text-slate-500">
            <p>The stadium is quiet... start the banter!</p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = user && Number(user.id) === Number(msg.user_id);
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
              >
                <div className="mb-0.5 flex items-center gap-1.5 px-1 text-[10px]">
                  <span className="font-semibold text-slate-400">
                    {isMine ? 'You' : msg.user_name}
                  </span>
                  <span className="text-slate-600">
                    {formatTime(msg.created_at)}
                  </span>
                </div>
                <div
                  className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs leading-relaxed ${
                    isMine
                      ? 'rounded-tr-sm bg-emerald-500/20 border border-emerald-500/35 text-emerald-50'
                      : 'rounded-tl-sm bg-slate-800/90 border border-slate-700/70 text-slate-100'
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Error Banner (422 Moderation / 429 Rate Limit / Auth) */}
      {errorState && (
        <div
          className={`mx-3 mb-2 flex items-start gap-2 rounded-xl border px-3 py-2 text-[11px] animate-slide-in ${
            errorState.status === 429
              ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
              : 'border-rose-500/50 bg-rose-500/15 text-rose-200'
          }`}
        >
          {errorState.status === 429 ? (
            <Timer className="h-4 w-4 shrink-0 mt-0.5" />
          ) : (
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
          )}
          <div>
            <span className="font-bold">
              {errorState.status === 422
                ? 'Blocked (HTTP 422): '
                : errorState.status === 429
                  ? 'Slow down (HTTP 429): '
                  : ''}
            </span>
            {errorState.message}
          </div>
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={handleSend}
        className="border-t border-slate-800 bg-slate-950/70 p-2.5 flex items-center gap-2"
      >
        <input
          type="text"
          maxLength={400}
          placeholder={
            user ? 'Cheer your team...' : 'Sign in to chat with fans...'
          }
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending || !text.trim()}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 transition hover:bg-emerald-400 active:scale-95 disabled:opacity-40"
          title="Send message"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
