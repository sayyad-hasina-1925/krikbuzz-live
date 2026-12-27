import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import { WebSocketServer, WebSocket } from 'ws';

import pool, { initDb } from './db.js';
import {
  requireAuth,
  requireAdmin,
  sanitizeUser,
  signToken,
} from './auth.js';
import { computeMatchSnapshot } from './stats.js';
import {
  checkChatModeration,
  answerMatchQuestion,
  isAiEnabled,
} from './ai.js';
import { generateNextBall, startAutoSimulator } from './simulator.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const app = express();
const server = http.createServer(app);

// Global middleware
app.use(cors());
app.use(express.json({ limit: '1mb' }));

// =====================================================================
// WebSocket Match Rooms (/ws?matchId=<id>&since=<seq>)
// =====================================================================
const wss = new WebSocketServer({ server, path: '/ws' });
const rooms = new Map(); // matchId -> Set<WebSocket>

function addSocketToRoom(matchId, ws) {
  if (!rooms.has(matchId)) {
    rooms.set(matchId, new Set());
  }
  rooms.get(matchId).add(ws);
}

function removeSocketFromRoom(matchId, ws) {
  const room = rooms.get(matchId);
  if (!room) return;
  room.delete(ws);
  if (room.size === 0) {
    rooms.delete(matchId);
  }
}

export function broadcastToMatch(matchId, payload) {
  const room = rooms.get(matchId);
  if (!room || room.size === 0) return;
  const raw = JSON.stringify(payload);
  for (const client of room) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(raw);
    }
  }
}

wss.on('connection', async (ws, req) => {
  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });

  let matchId = 'demo';
  let since = 0;

  try {
    const reqUrl = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
    matchId = (reqUrl.searchParams.get('matchId') || 'demo').trim() || 'demo';
    const sinceParam = Number(reqUrl.searchParams.get('since') ?? 0);
    since = Number.isFinite(sinceParam) && sinceParam >= 0 ? Math.floor(sinceParam) : 0;
  } catch {
    matchId = 'demo';
    since = 0;
  }

  ws.matchId = matchId;
  addSocketToRoom(matchId, ws);

  ws.on('close', () => {
    removeSocketFromRoom(matchId, ws);
  });
  ws.on('error', () => {
    removeSocketFromRoom(matchId, ws);
  });

  // Immediately replay all missed deliveries with seq > since
  try {
    const { rows } = await pool.query(
      'SELECT * FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC',
      [matchId, since]
    );
    for (const ball of rows) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'ball', ...ball }));
      }
    }
  } catch (err) {
    console.error('[ws] Replay query failed:', err.message);
  }
});

// Keepalive heartbeat every 30s to clean up dropped mobile connections
const wsHeartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);

wss.on('close', () => {
  clearInterval(wsHeartbeat);
});

// =====================================================================
// Rate Limiter for Fan Chat (max 5 messages per 10 seconds per user)
// =====================================================================
const chatRateMap = new Map(); // userId -> number[] timestamps

function checkChatRateLimit(userId) {
  const now = Date.now();
  const windowMs = 10_000;
  const maxMsgs = 5;

  const timestamps = (chatRateMap.get(userId) || []).filter(
    (t) => now - t < windowMs
  );

  if (timestamps.length >= maxMsgs) {
    const retryAfterSec = Math.ceil((windowMs - (now - timestamps[0])) / 1000);
    return { allowed: false, retryAfterSec };
  }

  timestamps.push(now);
  chatRateMap.set(userId, timestamps);
  return { allowed: true };
}

// =====================================================================
// REST API Endpoints
// =====================================================================

// Health check
app.get('/api/health', (_req, res) => {
  return res.status(200).json({ status: 'ok' });
});

// Auth: Signup
app.post('/api/auth/signup', async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const name = String(req.body?.name || '').trim();
    const requestedRole = req.body?.role === 'admin' ? 'admin' : 'fan';

    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Valid email is required' });
    }
    if (password.length < 6) {
      return res
        .status(400)
        .json({ error: 'Password must be at least 6 characters' });
    }
    if (!name) {
      return res.status(400).json({ error: 'Name is required' });
    }

    const existing = await pool.query(
      'SELECT id FROM users WHERE email = $1',
      [email]
    );
    if (existing.rowCount > 0) {
      return res.status(409).json({ error: 'Email is already registered' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const { rows } = await pool.query(
      `INSERT INTO users (name, email, password_hash, role, points)
       VALUES ($1, $2, $3, $4, 0)
       RETURNING id, name, email, role, points`,
      [name, email, passwordHash, requestedRole]
    );

    const user = sanitizeUser(rows[0]);
    const token = signToken(user);
    return res.status(201).json({ token, user });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Email is already registered' });
    }
    console.error('[auth/signup] Error:', err.message);
    return res.status(500).json({ error: 'Failed to create account' });
  }
});

// Auth: Login
app.post('/api/auth/login', async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const { rows } = await pool.query(
      'SELECT id, name, email, password_hash, role, points FROM users WHERE email = $1',
      [email]
    );

    if (rows.length === 0) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const userRow = rows[0];
    const valid = await bcrypt.compare(password, userRow.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const user = sanitizeUser(userRow);
    const token = signToken(user);
    return res.status(200).json({ token, user });
  } catch (err) {
    console.error('[auth/login] Error:', err.message);
    return res.status(500).json({ error: 'Login failed' });
  }
});

// Auth: Current user profile (helpful for client session refresh)
app.get('/api/auth/me', requireAuth, (req, res) => {
  return res.status(200).json({ user: req.user });
});

// Matches list
app.get('/api/matches', async (_req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT id, team_a, team_b, status, current_innings, created_at FROM matches ORDER BY created_at ASC'
    );
    return res.status(200).json(rows);
  } catch (err) {
    console.error('[matches] Error:', err.message);
    return res.status(500).json({ error: 'Failed to load matches' });
  }
});

// Balls replay endpoint
app.get('/api/matches/:id/balls', async (req, res) => {
  try {
    const matchId = req.params.id;
    const sinceParam = Number(req.query.since ?? 0);
    const since =
      Number.isFinite(sinceParam) && sinceParam >= 0
        ? Math.floor(sinceParam)
        : 0;

    const { rows } = await pool.query(
      `SELECT id, match_id, seq, innings, over_num, ball_in_over,
              runs, is_wicket, is_extra, batter, bowler, commentary, created_at
       FROM balls
       WHERE match_id = $1 AND seq > $2
       ORDER BY seq ASC`,
      [matchId, since]
    );

    return res.status(200).json({ balls: rows });
  } catch (err) {
    console.error('[balls] Error:', err.message);
    return res.status(500).json({ error: 'Failed to fetch balls' });
  }
});

// Submit over prediction (Authenticated)
app.post('/api/matches/:id/predictions', requireAuth, async (req, res) => {
  try {
    const matchId = req.params.id;
    const innings = Number(req.body?.innings);
    const overRaw = req.body?.over ?? req.body?.over_num;
    const overNum = Number(overRaw);
    const bucket = String(req.body?.bucket || '').trim();

    if (!Number.isInteger(innings) || innings < 1 || innings > 2) {
      return res.status(400).json({ error: 'Invalid innings (must be 1 or 2)' });
    }
    if (!Number.isInteger(overNum) || overNum < 0) {
      return res
        .status(400)
        .json({ error: 'Invalid over (must be a non-negative integer)' });
    }
    if (!['0-5', '6-10', '11+'].includes(bucket)) {
      return res
        .status(400)
        .json({ error: "Invalid bucket (must be '0-5', '6-10', or '11+')" });
    }

    const matchRes = await pool.query('SELECT id FROM matches WHERE id = $1', [
      matchId,
    ]);
    if (matchRes.rowCount === 0) {
      return res.status(404).json({ error: 'Match not found' });
    }

    // Reject if the over (or any later over in this innings) has already started
    const startedRes = await pool.query(
      `SELECT 1 FROM balls
       WHERE match_id = $1 AND innings = $2 AND over_num >= $3
       LIMIT 1`,
      [matchId, innings, overNum]
    );
    if (startedRes.rowCount > 0) {
      return res
        .status(400)
        .json({ error: `Over ${overNum} has already started` });
    }

    // Reject if user already predicted this over
    const existingRes = await pool.query(
      `SELECT id FROM predictions
       WHERE user_id = $1 AND match_id = $2 AND innings = $3 AND over_num = $4`,
      [req.user.id, matchId, innings, overNum]
    );
    if (existingRes.rowCount > 0) {
      return res
        .status(400)
        .json({ error: `You already placed a prediction for over ${overNum}` });
    }

    const { rows } = await pool.query(
      `INSERT INTO predictions (user_id, match_id, innings, over_num, bucket)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, user_id, match_id, innings, over_num, bucket, points_awarded, created_at`,
      [req.user.id, matchId, innings, overNum, bucket]
    );

    return res.status(201).json({ prediction: rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res
        .status(400)
        .json({ error: 'You already placed a prediction for this over' });
    }
    console.error('[predictions] Error:', err.message);
    return res.status(500).json({ error: 'Failed to save prediction' });
  }
});

// Optional helper for UI: current user's predictions for a match
app.get('/api/matches/:id/predictions/me', requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, user_id, match_id, innings, over_num, bucket, points_awarded, created_at
       FROM predictions
       WHERE match_id = $1 AND user_id = $2
       ORDER BY innings DESC, over_num DESC
       LIMIT 30`,
      [req.params.id, req.user.id]
    );
    return res.status(200).json({ predictions: rows });
  } catch (err) {
    console.error('[predictions/me] Error:', err.message);
    return res.status(500).json({ error: 'Failed to load predictions' });
  }
});

// Leaderboard
app.get('/api/matches/:id/leaderboard', async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, name, role, points
       FROM users
       ORDER BY points DESC, id ASC
       LIMIT 25`
    );
    return res.status(200).json(rows);
  } catch (err) {
    console.error('[leaderboard] Error:', err.message);
    return res.status(500).json({ error: 'Failed to load leaderboard' });
  }
});

// Chat GET
app.get('/api/matches/:id/chat', async (req, res) => {
  try {
    const matchId = req.params.id;
    const { rows } = await pool.query(
      `SELECT id, match_id, user_id, user_name, text, created_at
       FROM chat_messages
       WHERE match_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT 100`,
      [matchId]
    );
    return res.status(200).json(rows.reverse());
  } catch (err) {
    console.error('[chat GET] Error:', err.message);
    return res.status(500).json({ error: 'Failed to load chat messages' });
  }
});

// Chat POST (Authenticated, rate-limited, moderated)
app.post('/api/matches/:id/chat', requireAuth, async (req, res) => {
  try {
    const matchId = req.params.id;
    const text = String(req.body?.text || '').trim();

    if (!text) {
      return res.status(400).json({ error: 'Message text is required' });
    }
    if (text.length > 400) {
      return res
        .status(400)
        .json({ error: 'Message must be 400 characters or fewer' });
    }

    // 1. Rate limit: max 5 messages per 10 seconds per user
    const rate = checkChatRateLimit(req.user.id);
    if (!rate.allowed) {
      return res.status(429).json({
        error: `Rate limit exceeded: max 5 messages per 10 seconds. Try again in ${rate.retryAfterSec}s.`,
      });
    }

    // 2. Ensure match exists
    const matchRes = await pool.query('SELECT id FROM matches WHERE id = $1', [
      matchId,
    ]);
    if (matchRes.rowCount === 0) {
      return res.status(404).json({ error: 'Match not found' });
    }

    // 3. Fast regex + Gemini AI toxicity check
    const moderation = await checkChatModeration(text);
    if (moderation.toxic) {
      return res.status(422).json({
        error: moderation.reason || 'Message blocked by moderation filter.',
      });
    }

    // 4. Persist & broadcast valid message
    const { rows } = await pool.query(
      `INSERT INTO chat_messages (match_id, user_id, user_name, text)
       VALUES ($1, $2, $3, $4)
       RETURNING id, match_id, user_id, user_name, text, created_at`,
      [matchId, req.user.id, req.user.name, text]
    );

    const message = rows[0];
    broadcastToMatch(matchId, { type: 'chat', message });

    return res.status(201).json({ message });
  } catch (err) {
    console.error('[chat POST] Error:', err.message);
    return res.status(500).json({ error: 'Failed to send message' });
  }
});

// Grounded AI Match Q&A
app.post('/api/matches/:id/ask', async (req, res) => {
  try {
    const matchId = req.params.id;
    const question = String(req.body?.question || '').trim();

    if (!question) {
      return res.status(400).json({ error: 'Question is required' });
    }
    if (question.length > 300) {
      return res
        .status(400)
        .json({ error: 'Question must be 300 characters or fewer' });
    }

    const matchRes = await pool.query(
      'SELECT id, team_a, team_b, status, current_innings FROM matches WHERE id = $1',
      [matchId]
    );
    if (matchRes.rowCount === 0) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const ballsRes = await pool.query(
      `SELECT seq, innings, over_num, ball_in_over, runs, is_wicket, is_extra, batter, bowler, commentary
       FROM balls
       WHERE match_id = $1
       ORDER BY seq ASC`,
      [matchId]
    );

    const snapshot = computeMatchSnapshot(matchRes.rows[0], ballsRes.rows);
    const answer = await answerMatchQuestion(question, snapshot);

    return res.status(200).json({ answer });
  } catch (err) {
    console.error('[ask] Error:', err.message);
    return res.status(500).json({ error: 'Failed to process question' });
  }
});

// Admin-only immediate ball simulation
app.post('/api/matches/:id/simulate', requireAdmin, async (req, res) => {
  try {
    const matchId = req.params.id;
    const result = await generateNextBall(matchId, broadcastToMatch);

    if (result.completed) {
      return res.status(200).json({
        message: 'Match already completed',
        ball: null,
      });
    }

    return res.status(201).json({
      ball: result.ball,
      settlement: result.settlement,
      matchUpdate: result.matchUpdate,
    });
  } catch (err) {
    if (err.status === 404) {
      return res.status(404).json({ error: err.message });
    }
    console.error('[simulate] Error:', err.message);
    return res.status(500).json({ error: 'Failed to simulate delivery' });
  }
});

// Return 404 JSON for unknown /api routes
app.use('/api/*', (_req, res) => {
  return res.status(404).json({ error: 'API route not found' });
});

// Serve built React frontend in production
const clientDistPath = path.resolve(__dirname, '../client/dist');
if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
  app.get('*', (_req, res) => {
    return res.sendFile(path.join(clientDistPath, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res.status(200).send(
      'Krikbuzz Live API is running. Build client with `npm run build` to serve the UI.'
    );
  });
}

// =====================================================================
// Boot Sequence
// =====================================================================
let simulatorTimer = null;

async function start() {
  try {
    await initDb();
    simulatorTimer = startAutoSimulator(broadcastToMatch);

    server.listen(PORT, () => {
      console.log(
        `[server] Krikbuzz Live listening on http://localhost:${PORT} (AI: ${isAiEnabled() ? 'Gemini 2.5 Flash' : 'fallback'})`
      );
    });
  } catch (err) {
    console.error('[server] Fatal startup error:', err);
    process.exit(1);
  }
}

function shutdown(signal) {
  console.log(`[server] Received ${signal}, shutting down...`);
  if (simulatorTimer) clearInterval(simulatorTimer);
  clearInterval(wsHeartbeat);
  wss.close();
  server.close(async () => {
    await pool.end().catch(() => {});
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

start();
