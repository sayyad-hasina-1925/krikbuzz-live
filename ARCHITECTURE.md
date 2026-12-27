# Krikbuzz Live — System Architecture

## 1. High-Level System Diagram

```text
+-------------------------------------------------------------------------+
|                    Mobile-First React Client (client/)                  |
|   max-w-md Dark Stadium UI | Header Scorecard | 4 Tabs                  |
|   Refs: lastSeqRef, seenSeqRef (Set) for lossless, deduped WS replay    |
+--------------------+----------------------------------+-----------------+
                     | HTTPS (REST /api/*)              | WSS /ws?matchId=demo&since=<seq>
                     v                                  v
+-------------------------------------------------------------------------+
|                  Single-Server Node.js Host (server/)                   |
|                                                                         |
|  +-----------------------+    +-------------------------------------+   |
|  |  Express REST Router  |    |   Native ws WebSocket Server (/ws)  |   |
|  |  - /api/health        |    |   - Match rooms: Map<matchId, Set>  |   |
|  |  - /api/auth/*        |    |   - On connect: replay seq > since  |   |
|  |  - /api/matches/*     |    |   - Live fan-out (<100ms)           |   |
|  |  - Static client/dist |    |   - 30s ping/pong heartbeat         |   |
|  +-----------+-----------+    +------------------+------------------+   |
|              |                                   ^                      |
|              v                                   | emit events          |
|  +-----------------------+    +------------------+------------------+   |
|  |   Chat Rate Limiter   |    |    Match Simulator (simulator.js)   |   |
|  |   5 msgs / 10s / user |    |    - 4s loop + Admin + Bowl         |   |
|  |   + Dual Moderation   |    |    - Per-match Promise mutex        |   |
|  +-----------+-----------+    |    - Legal ball counter             |   |
|              |                |    - Transactional over settlement  |   |
|              |                +----------+---------------+----------+   |
|              |                           |               |              |
|              v                           v               | async        |
|  +-----------------------+    +----------+----------+    v              |
|  | Stats Engine          |    |  PostgreSQL (Neon)  |  +--------------+ |
|  | (server/stats.js)     |<-->|  - users            |  | Gemini 2.5   | |
|  | Exact arithmetic only |    |  - matches          |  | Flash API    | |
|  +-----------+-----------+    |  - balls (seq uniq) |  | (@google/    | |
|              |                |  - predictions      |  |  genai)      | |
|              +--------------->|  - chat_messages    |  | - Commentary | |
|                JSON snapshot  +---------------------+  | - Moderation | |
|                                                        | - Ask AI Q&A | |
|                                                        +--------------+ |
+-------------------------------------------------------------------------+
```

---

## 2. Reconnect Replay & Exactly-Once Delivery

Mobile fans frequently switch networks (Wi-Fi -> 4G -> elevator -> 5G). Krikbuzz Live guarantees **zero missed balls** and **zero duplicate cards**:

1. **Monotonic Sequence Numbers (`balls.seq`)**:
   - Every delivery in a match receives a strictly increasing integer `seq` enforced by a PostgreSQL `UNIQUE(match_id, seq)` constraint.
   - A per-match async mutex (`withMatchLock`) serializes the 4-second auto-simulator and admin `+ Bowl` requests so concurrent writes can never race on `seq`.

2. **Server-Side Replay on Handshake**:
   - Clients connect to `/ws?matchId=<id>&since=<lastSeq>`.
   - Before/while registering the socket in the match room, the server executes:
     ```sql
     SELECT * FROM balls
     WHERE match_id = $1 AND seq > $2
     ORDER BY seq ASC
     ```
   - Every missed delivery is sent immediately as `{"type":"ball", ...ball}`.

3. **Client-Side Cursor & Deduplication (`useRef`)**:
   - `App.jsx` keeps `lastSeqRef = useRef(0)` and `seenSeqRef = useRef(new Set())` outside React render state so WebSocket callbacks never suffer from stale closures.
   - Incoming `ball` frames are checked against `seenSeqRef.current.has(seq)` — duplicates are dropped instantly even if a live broadcast overlaps with the replay query.
   - Valid balls update `lastSeqRef.current = Math.max(lastSeqRef.current, seq)`.
   - On unexpected disconnect, the client reconnects with exponential backoff (`1s -> 1.6s -> 2.5s -> ... -> 10s`), passing the latest `since=${lastSeqRef.current}`.

---

## 3. Non-Blocking AI Commentary Pipeline

External LLM latency must **never** delay live sports scores:

```text
t =   0ms  Delivery rolled & inserted into PostgreSQL with fallback commentary
t =   8ms  WS broadcasts {"type": "ball", ...ball} to match room (<100ms SLA)
t =  10ms  setImmediate() dispatches Gemini 2.5 Flash prompt in background
t = 900ms  Gemini returns 1-sentence commentary
t = 910ms  UPDATE balls SET commentary = $1 WHERE match_id = $2 AND seq = $3
t = 915ms  WS broadcasts {"type": "commentary_update", "seq": ..., "commentary": ...}
```

If Gemini times out (8s cap) or `GEMINI_API_KEY` is unset, the ball keeps its crisp local fallback commentary with zero disruption.

---

## 4. Anti-Hallucination Design (Ask AI)

LLMs naturally invent plausible-sounding numbers when asked about live sports. Krikbuzz Live prevents hallucinations structurally:

1. **Zero Raw Generation of Totals**:
   - On `POST /api/matches/:id/ask`, the backend queries `balls` from PostgreSQL and executes `computeMatchSnapshot()` (`server/stats.js`).
   - Exact integers/floats are calculated deterministically: `totalRuns`, `wickets`, `overs`, `runRate`, `extras`, `fours`, `sixes`, `lastOverRuns`, `batterStats`, `bowlerStats`, `lastBall`, `lastWicket`, and `recentBalls`.
2. **Strict Grounding Prompt & Zero Temperature**:
   - The LLM receives **only** the serialized JSON snapshot + the user's question with `temperature: 0` and the mandatory system instruction:
     > *"Answer using ONLY the provided match data. If the answer is not in the data, reply 'I don't have enough match data to answer that.' Never guess or invent numbers."*
3. **Deterministic Fallback**:
   - If Gemini is unconfigured or fails, a rule-based responder answers strictly from the exact snapshot and replies `"I don't have enough match data to answer that."` for out-of-scope questions (e.g., weather, toss, salaries, future predictions).

---

## 5. Prediction Settlement & Integrity

- Users submit `{ innings, over, bucket }` where `bucket ∈ {'0-5', '6-10', '11+'}`.
- **Closed-over guard**: rejects with `400` if any ball with `over_num >= over` already exists in that innings.
- **Duplicate guard**: enforced both in application logic and via PostgreSQL `UNIQUE(user_id, match_id, innings, over_num)`.
- **Atomic settlement**: inside the same DB transaction as the 6th legal ball (`!is_extra && ball_in_over === 6`), pending predictions are locked with `FOR UPDATE`, scored (`10` exact / `3` adjacent / `0` otherwise), and credited to `users.points`.

---

## 6. Scaling Plan for 100,000 Concurrent Fans

Today's single-node server handles a few thousand concurrent WebSocket viewers comfortably. To scale cleanly to **100,000 concurrent fans** for a high-profile match:

### A. Horizontal WebSocket Fan-Out Tier
- Split the monolith into:
  - **Ingest / Match Service** (1 active leader + standby via Postgres advisory lock) running the simulator/provider feed, settlement transactions, and DB writes.
  - **Stateless WS Gateway Nodes** (e.g., 10 nodes x 10k concurrent sockets each; ~1–2GB RAM per node with tuned `ulimit -n`).
- Introduce **Redis Pub/Sub** (or NATS JetStream) as the fan-out bus:
  - Match Service publishes `match:{id}` events once to Redis.
  - Every WS Gateway subscribes and pushes locally to its connected sockets.
- Terminate TLS at a load balancer (Cloudflare / AWS ALB / Envoy) with sticky-free routing because reconnect replay is already driven by `since=<seq>`.

### B. Read-Path Offloading & Caching
- **Replay Burst Protection**: When 50k fans reconnect simultaneously after a stadium tower blip, cache the latest 200 balls of each match in a **Redis Sorted Set** (`ZADD match:{id}:balls seq json`) so `since=<seq>` replays are served via `ZRANGEBYSCORE` in sub-millisecond RAM without hitting PostgreSQL.
- Use `GET /api/matches/:id/balls?since=<seq>` behind a short-TTL CDN rule (1–2s `Cache-Control: s-maxage=1`) for extreme fallback spikes.
- Cache `/api/matches/:id/leaderboard` in Redis (`ZREVRANGE`, 2–5s TTL) updated on `prediction_settled` rather than sorting `users` on every page load.

### C. Database & Rate-Limiting Durability
- Move chat rate limiting from in-memory `Map` to a **Redis sliding window** (Lua script or `INCR` + `EXPIRE`) so limits remain consistent across multiple API replicas.
- Run **PgBouncer** in transaction-pooling mode in front of PostgreSQL (built into Neon's pooled endpoint) and route read-heavy analytics to a read replica.
- Partition `balls` and `chat_messages` by `match_id` or date once history exceeds tens of millions of rows.

### D. AI Cost & Latency Controls
- Deduplicate commentary calls per `(match_id, seq)` using an idempotent lock so only one worker calls Gemini.
- Add semantic/normalized caching for `POST /api/matches/:id/ask` keyed by `(match_id, lastSeq, normalizedQuestion)` — popular questions like *"What is the run rate?"* hit cache instead of invoking Gemini 10,000 times per over.
- Add per-IP / per-user quota on `/ask` and offload chat moderation to a fast async queue for ultra-high chat throughput if needed.

### E. Observability & SLOs
- Track WebSocket active connections, broadcast P99 latency (target `<100ms`), replay depth, Redis pub/sub lag, DB pool saturation, and Gemini error/timeout rates via Prometheus + Grafana or OpenTelemetry.
- Add graceful draining on deploys (close sockets with reconnect code `1012` so clients stagger reconnects with jitter + `since=<lastSeq>`).
