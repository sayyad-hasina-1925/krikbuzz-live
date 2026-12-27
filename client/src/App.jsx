import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Radio, Target, MessageCircle, Sparkles } from 'lucide-react';
import {
  getStoredUser,
  saveAuth,
  clearAuth,
  getStoredToken,
  fetchMatches,
  fetchMe,
  fetchLeaderboard,
  fetchChatMessages,
  fetchMyPredictions,
  simulateNextBall,
} from './api.js';
import HeaderScorecard from './components/HeaderScorecard.jsx';
import AuthBar from './components/AuthBar.jsx';
import FeedTab from './components/FeedTab.jsx';
import PredictTab from './components/PredictTab.jsx';
import ChatTab from './components/ChatTab.jsx';
import AskAITab from './components/AskAITab.jsx';

const MATCH_ID = 'demo';

const TABS = [
  { id: 'feed', label: 'Feed', Icon: Radio },
  { id: 'predict', label: 'Predict', Icon: Target },
  { id: 'chat', label: 'Chat', Icon: MessageCircle },
  { id: 'ask', label: 'Ask AI', Icon: Sparkles },
];

export default function App() {
  const [activeTab, setActiveTab] = useState('feed');
  const [match, setMatch] = useState({
    id: MATCH_ID,
    team_a: 'India',
    team_b: 'Australia',
    status: 'LIVE',
    current_innings: 1,
  });
  const [balls, setBalls] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [myPredictions, setMyPredictions] = useState([]);
  const [user, setUser] = useState(() => getStoredUser());
  const [wsStatus, setWsStatus] = useState('connecting');
  const [bowling, setBowling] = useState(false);
  const [toast, setToast] = useState(null);

  // Critical reconnect replay refs (zero duplicate balls across reconnects)
  const lastSeqRef = useRef(0);
  const seenSeqRef = useRef(new Set());
  const wsRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const reconnectAttemptRef = useRef(0);
  const userRef = useRef(user);
  const toastTimerRef = useRef(null);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const showToast = useCallback((text, tone = 'emerald') => {
    setToast({ text, tone });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3500);
  }, []);

  // Load initial metadata (matches, chat history, leaderboard)
  const refreshLeaderboardAndUser = useCallback(async () => {
    try {
      const lb = await fetchLeaderboard(MATCH_ID);
      if (Array.isArray(lb)) {
        setLeaderboard(lb);
      } else if (Array.isArray(lb?.leaderboard)) {
        setLeaderboard(lb.leaderboard);
      }
    } catch {
      // ignore transient errors
    }

    if (getStoredToken()) {
      try {
        const me = await fetchMe();
        if (me?.user) {
          setUser(me.user);
          saveAuth(getStoredToken(), me.user);
        }
      } catch (err) {
        if (err.status === 401) {
          clearAuth();
          setUser(null);
        }
      }

      try {
        const preds = await fetchMyPredictions(MATCH_ID);
        setMyPredictions(preds?.predictions || []);
      } catch {
        // ignore
      }
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const list = await fetchMatches();
        const matches = Array.isArray(list) ? list : list?.matches || [];
        const demoMatch = matches.find((m) => m.id === MATCH_ID) || matches[0];
        if (demoMatch) setMatch(demoMatch);
      } catch {
        // keep default shell metadata
      }

      try {
        const msgs = await fetchChatMessages(MATCH_ID);
        const list = Array.isArray(msgs) ? msgs : msgs?.messages || [];
        setChatMessages(list);
      } catch {
        // ignore
      }

      await refreshLeaderboardAndUser();
    })();
  }, [refreshLeaderboardAndUser]);

  // Native WebSocket connection with automatic reconnect & seq replay
  const connectWebSocket = useCallback(() => {
    if (wsRef.current) {
      try {
        wsRef.current.onclose = null;
        wsRef.current.close();
      } catch {
        // ignore
      }
    }
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }

    setWsStatus('connecting');
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(
      MATCH_ID
    )}&since=${lastSeqRef.current}`;

    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      reconnectAttemptRef.current = 0;
      setWsStatus('connected');
    };

    ws.onmessage = (event) => {
      let data;
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }

      if (data.type === 'ball') {
        const seq = Number(data.seq);
        if (!Number.isFinite(seq) || seenSeqRef.current.has(seq)) {
          return;
        }
        seenSeqRef.current.add(seq);
        if (seq > lastSeqRef.current) {
          lastSeqRef.current = seq;
        }

        const { type: _t, ...ball } = data;
        setBalls((prev) => {
          const next = [...prev, ball];
          next.sort((a, b) => Number(a.seq) - Number(b.seq));
          return next;
        });
      } else if (data.type === 'commentary_update') {
        const seq = Number(data.seq);
        setBalls((prev) =>
          prev.map((b) =>
            Number(b.seq) === seq
              ? { ...b, commentary: data.commentary, aiEnhanced: true }
              : b
          )
        );
      } else if (data.type === 'chat' && data.message) {
        setChatMessages((prev) => {
          if (prev.some((m) => m.id === data.message.id)) return prev;
          return [...prev, data.message];
        });
      } else if (data.type === 'prediction_settled') {
        refreshLeaderboardAndUser();
        const me = userRef.current;
        if (me && Array.isArray(data.settled)) {
          const myHit = data.settled.find(
            (s) => Number(s.user_id) === Number(me.id)
          );
          if (myHit) {
            if (myHit.points_awarded > 0) {
              showToast(
                `Over ${data.over_num} settled (${data.total_runs} runs): +${myHit.points_awarded} pts!`,
                'amber'
              );
            } else {
              showToast(
                `Over ${data.over_num} settled (${data.total_runs} runs): 0 pts`,
                'slate'
              );
            }
          }
        }
      } else if (data.type === 'match_update') {
        setMatch((prev) => ({
          ...prev,
          current_innings: data.current_innings ?? prev.current_innings,
          status: data.status ?? prev.status,
        }));
      }
    };

    ws.onclose = () => {
      setWsStatus('offline');
      const attempt = reconnectAttemptRef.current + 1;
      reconnectAttemptRef.current = attempt;
      const delay = Math.min(10000, 1000 * Math.pow(1.6, attempt - 1));
      reconnectTimerRef.current = setTimeout(() => {
        connectWebSocket();
      }, delay);
    };

    ws.onerror = () => {
      ws.close();
    };
  }, [refreshLeaderboardAndUser, showToast]);

  useEffect(() => {
    connectWebSocket();
    return () => {
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
      }
    };
  }, [connectWebSocket]);

  // Compute live header scorecard & next predictable over from deduplicated balls
  const scorecard = useMemo(() => {
    const currentInningsBalls = balls.filter(
      (b) => Number(b.innings) === Number(match.current_innings)
    );

    let totalRuns = 0;
    let wickets = 0;
    let legalBalls = 0;
    let maxOverSeen = -1;

    for (const b of currentInningsBalls) {
      totalRuns += Number(b.runs) || 0;
      if (b.is_wicket) wickets += 1;
      if (!b.is_extra) legalBalls += 1;
      if (Number(b.over_num) > maxOverSeen) maxOverSeen = Number(b.over_num);
    }

    const overs = `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
    const runRate =
      legalBalls > 0 ? ((totalRuns / legalBalls) * 6).toFixed(2) : '0.00';

    const nextOverNum = maxOverSeen + 1;
    const recentBalls = currentInningsBalls.slice(-8);

    return {
      totalRuns,
      wickets,
      legalBalls,
      overs,
      runRate,
      nextOverNum,
      recentBalls,
    };
  }, [balls, match.current_innings]);

  function handleAuthSuccess(token, authedUser) {
    saveAuth(token, authedUser);
    setUser(authedUser);
    showToast(`Welcome, ${authedUser.name}!`, 'emerald');
    refreshLeaderboardAndUser();
  }

  function handleLogout() {
    clearAuth();
    setUser(null);
    setMyPredictions([]);
    showToast('Signed out', 'slate');
  }

  async function handleAdminBowl() {
    if (bowling) return;
    setBowling(true);
    try {
      await simulateNextBall(MATCH_ID);
    } catch (err) {
      showToast(err.message, 'rose');
    } finally {
      setBowling(false);
    }
  }

  function handlePredictionSaved(pred) {
    setMyPredictions((prev) => [pred, ...prev]);
  }

  return (
    <div className="min-h-screen bg-[#04080d] text-slate-100">
      <div className="stadium-shell max-w-md mx-auto min-h-screen flex flex-col border-x border-slate-900/90 relative">
        <HeaderScorecard
          match={match}
          scorecard={scorecard}
          wsStatus={wsStatus}
          onReconnect={connectWebSocket}
          user={user}
          onAdminBowl={handleAdminBowl}
          bowling={bowling}
        />

        <AuthBar
          user={user}
          onAuthSuccess={handleAuthSuccess}
          onLogout={handleLogout}
        />

        {/* Floating Toast */}
        {toast && (
          <div className="fixed left-1/2 top-3 z-50 w-[90%] max-w-sm -translate-x-1/2 animate-slide-in">
            <div
              className={`rounded-xl border px-3.5 py-2 text-center text-xs font-semibold shadow-2xl backdrop-blur ${
                toast.tone === 'amber'
                  ? 'border-amber-400/50 bg-amber-950/90 text-amber-200'
                  : toast.tone === 'rose'
                    ? 'border-rose-400/50 bg-rose-950/90 text-rose-200'
                    : toast.tone === 'slate'
                      ? 'border-slate-700 bg-slate-900/95 text-slate-200'
                      : 'border-emerald-400/50 bg-emerald-950/90 text-emerald-200'
              }`}
            >
              {toast.text}
            </div>
          </div>
        )}

        {/* Active Tab Content */}
        <main className="flex-1 px-3.5 pt-3.5 pb-24">
          {activeTab === 'feed' && <FeedTab balls={balls} />}
          {activeTab === 'predict' && (
            <PredictTab
              matchId={MATCH_ID}
              currentInnings={match.current_innings}
              nextOverNum={scorecard.nextOverNum}
              user={user}
              myPredictions={myPredictions}
              leaderboard={leaderboard}
              onPredictionSaved={handlePredictionSaved}
            />
          )}
          {activeTab === 'chat' && (
            <ChatTab matchId={MATCH_ID} messages={chatMessages} user={user} />
          )}
          {activeTab === 'ask' && <AskAITab matchId={MATCH_ID} />}
        </main>

        {/* Sticky Mobile Bottom Tab Navigation */}
        <nav className="fixed bottom-0 left-1/2 z-30 w-full max-w-md -translate-x-1/2 border-t border-slate-800/90 bg-[#08101a]/95 backdrop-blur-md">
          <div className="grid grid-cols-4 px-2 py-1.5">
            {TABS.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-bold transition ${
                    active
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 ${active ? 'text-emerald-400' : ''}`}
                    strokeWidth={active ? 2.5 : 2}
                  />
                  {label}
                </button>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}
