# Krikbuzz Live

A real-time, mobile-first interactive cricket match center built as a single-server monorepo (`server/` + `client/`). REST APIs, native WebSockets (`ws`), and the production React build are all served from a single port — ready to deploy on **Render + Neon PostgreSQL**.

---

## Features Checklist

- [x] **Single-server monorepo** serving REST API, native `ws` WebSockets (`/ws?matchId=<id>&since=<seq>`), and compiled React frontend (`client/dist`)
- [x] **Auto-migrating PostgreSQL schema** (`server/schema.sql`) executed automatically on server boot
- [x] **Auto-seeded demo match & accounts** (`demo`: India vs Australia, plus Admin and Fan users)
- [x] **4-second auto-simulator** with realistic deliveries, legal-ball tracking (extras don't increment legal ball count), innings rollover, and per-match mutex locking
- [x] **Admin `+ Bowl` control** (`POST /api/matches/:id/simulate`, protected by `403` for non-admin roles)
- [x] **Non-blocking AI commentary** via `@google/genai` (`gemini-2.5-flash`): instant fallback emitted (<100ms), then upgraded asynchronously via `commentary_update`
- [x] **Reconnect-safe WebSocket replay** using `lastSeq` + `seenSeq` `Set` in `useRef` to guarantee zero duplicate or missed balls
- [x] **Over-by-over predictions & live leaderboard** (`0-5`, `6-10`, `11+`), settling automatically after the 6th legal ball (`+10` exact, `+3` adjacent)
- [x] **Real-time fan chat** with per-user sliding-window rate limit (5 msgs / 10s -> HTTP `429`) and dual regex + Gemini toxicity moderation (HTTP `422`)
- [x] **Grounded Ask AI assistant** passing only backend-computed JSON totals to Gemini Flash with strict anti-hallucination instructions (and a deterministic grounded local fallback)
- [x] **Mobile-first dark stadium UI** (`max-w-md mx-auto`) with live header scorecard, recent ball chips, connection status badge, quick demo login bar, and 4 tabs (Feed, Predict, Chat, Ask AI)

---

## Test Credentials (Auto-Seeded on Startup)

| Role | Email | Password | Capabilities |
| :--- | :--- | :--- | :--- |
| **Admin** | `admin@krikbuzz.live` | `Admin@123` | All fan features + `+ Bowl` button (`POST /api/matches/:id/simulate`) |
| **Fan** | `fan@krikbuzz.live` | `Fan@123` | Predict overs, live chat, leaderboard, Ask AI |

Both accounts can be logged in with a single tap from the header's **Fan Demo** / **Admin Demo** buttons.

---

## Project Structure

```text
krikbuzz-live/
├── package.json              # Root orchestration scripts
├── render.yaml               # One-click Render deployment blueprint
├── .env.example              # Environment variable template
├── .gitignore
├── README.md
├── ARCHITECTURE.md
├── server/
│   ├── package.json
│   ├── schema.sql            # PostgreSQL DDL + seed match 'demo'
│   ├── db.js                 # pg Pool, auto-migration, seed users
│   ├── auth.js               # bcryptjs + JWT auth middleware
│   ├── stats.js              # Deterministic live match stats calculator
│   ├── ai.js                 # @google/genai (gemini-2.5-flash) integration + fallbacks
│   ├── simulator.js          # Ball engine, prediction settlement, 4s auto-loop
│   └── server.js             # Express API, native ws server, static SPA host
└── client/
    ├── package.json
    ├── vite.config.js        # Dev proxy for /api and /ws
    ├── tailwind.config.js
    ├── postcss.config.js
    ├── index.html
    └── src/
        ├── main.jsx
        ├── index.css         # Dark stadium theme styles
        ├── api.js            # REST client with JWT support
        ├── App.jsx           # WS replay state manager + 4-tab layout
        └── components/
            ├── HeaderScorecard.jsx
            ├── AuthBar.jsx
            ├── FeedTab.jsx
            ├── PredictTab.jsx
            ├── ChatTab.jsx
            └── AskAITab.jsx
```

---

## Quick Start (Local Development)

### Prerequisites
- **Node.js** `>= 18`
- **PostgreSQL** `>= 14` (local or cloud Neon PostgreSQL)
- Optional: **Google Gemini API Key** (`GEMINI_API_KEY`) for live AI commentary, moderation, and Q&A

### 1. Configure Environment
```bash
cp .env.example server/.env
```
Update `server/.env`:
```env
PORT=3000
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/krikbuzz_live
DATABASE_SSL=false
JWT_SECRET=your-long-random-secret
GEMINI_API_KEY=your-gemini-api-key
SIMULATOR_INTERVAL_MS=4000
ENABLE_SIMULATOR=true
```
> When using Neon PostgreSQL, set `DATABASE_SSL=true` and paste the Neon connection string into `DATABASE_URL`.

### 2. Install Dependencies
```bash
npm run install:all
```

### 3. Production Build & Single-Server Start
```bash
npm run build
npm start
```
Open `http://localhost:3000`. The server automatically creates all database tables, seeds `admin@krikbuzz.live` and `fan@krikbuzz.live`, seeds match `demo`, starts the 4-second auto-simulator, and serves the compiled React app from `client/dist`.

### 4. Dev Mode (Hot Reload)
Run in two terminals:
```bash
# Terminal 1 (API + WebSocket on :3000)
npm run dev:server

# Terminal 2 (Vite dev server on :5173 with /api and /ws proxy)
npm run dev:client
```
Open `http://localhost:5173`.

---

## API & WebSocket Reference

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Returns `200 {"status":"ok"}` |
| `POST` | `/api/auth/signup` | Public | `{email, password, name, role?}` -> `201 {"token","user"}` |
| `POST` | `/api/auth/login` | Public | `{email, password}` -> `200 {"token","user"}` |
| `GET` | `/api/auth/me` | Bearer | Returns refreshed authenticated user |
| `GET` | `/api/matches` | Public | Returns list of matches (includes `demo`) |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public | Returns `{"balls":[...]}` where `seq > since` ordered `ASC` |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Public | Replays missed balls as `{"type":"ball",...ball}`, streams live updates |
| `POST` | `/api/matches/:id/predictions` | Bearer | `{innings, over, bucket}` (`0-5`, `6-10`, `11+`). `400` if started/duplicate |
| `GET` | `/api/matches/:id/predictions/me` | Bearer | Current user's predictions for this match |
| `GET` | `/api/matches/:id/leaderboard` | Public | Top users ordered by `points DESC` |
| `GET` | `/api/matches/:id/chat` | Public | Recent fan chat messages |
| `POST` | `/api/matches/:id/chat` | Bearer | `{text}`. `429` (>5/10s), `422` (toxic/abusive) |
| `POST` | `/api/matches/:id/ask` | Public | `{question}` -> `{"answer":"..."}` grounded in exact backend stats |
| `POST` | `/api/matches/:id/simulate` | Admin | Generates next ball immediately (`403` for non-admin) |

---

## Deployment on Render + Neon PostgreSQL

1. Create a free PostgreSQL database on [Neon](https://neon.tech) and copy its pooled `DATABASE_URL`.
2. Push this repository to GitHub.
3. On [Render](https://render.com), create a new **Blueprint** (auto-detects `render.yaml`) or a **Web Service**:
   - **Build Command:** `npm --prefix server install && npm --prefix client install && npm --prefix client run build`
   - **Start Command:** `npm --prefix server start`
   - **Health Check Path:** `/api/health`
   - **Environment Variables:** `NODE_ENV=production`, `DATABASE_SSL=true`, `DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY` (optional)
4. Deploy — the database schema and seed accounts initialize automatically on first boot.

---

## AI Usage Log

This project uses `@google/genai` with **`gemini-2.5-flash`** in three strictly bounded roles inside `server/ai.js`:

1. **Async Live Commentary (`generateAICommentary`)**
   - Runs strictly *after* the ball is saved to PostgreSQL and broadcast via WebSocket with an instant fallback string.
   - Generates a single punchy TV-style sentence (<= 22 words, no markdown/emojis) with an 8-second timeout.
   - On success, updates `balls.commentary` and broadcasts `{"type":"commentary_update","seq":...,"commentary":...}`.
   - Failure mode: graceful no-op (fallback commentary stays visible).

2. **Two-Stage Chat Moderation (`checkChatModeration`)**
   - Stage 1: Synchronous regex filter for explicit slurs, profanity, and violent threats.
   - Stage 2: Gemini Flash binary classification (`TOXIC` vs `SAFE`) with `temperature: 0` and a 4.5-second timeout.
   - Toxic messages are rejected with **HTTP 422** before ever touching PostgreSQL or WebSocket rooms.

3. **Grounded Match Q&A (`answerMatchQuestion`)**
   - Backend (`server/stats.js`) computes exact live totals (`totalRuns`, `wickets`, `overs`, `runRate`, `batterStats`, `bowlerStats`, `lastOverRuns`, `lastWicket`, `recentBalls`) directly from PostgreSQL rows.
   - Passes **only** that JSON snapshot to Gemini Flash at `temperature: 0` with the exact system instruction: *"Answer using ONLY the provided match data. If the answer is not in the data, reply 'I don't have enough match data to answer that.' Never guess or invent numbers."*
   - When `GEMINI_API_KEY` is omitted, a deterministic local responder answers strictly from the same computed JSON snapshot and rejects out-of-scope questions with the identical fallback phrase.
