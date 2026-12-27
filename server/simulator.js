import pool from './db.js';
import {
  generateFallbackCommentary,
  generateAICommentary,
} from './ai.js';
import { getBucketForRuns } from './stats.js';

const BUCKETS = ['0-5', '6-10', '11+'];
const MAX_OVERS_PER_INNINGS = 20;

const ROSTERS = {
  India: {
    batters: [
      'Rohit Sharma',
      'Yashasvi Jaiswal',
      'Virat Kohli',
      'Suryakumar Yadav',
      'Rishabh Pant',
      'Hardik Pandya',
      'Ravindra Jadeja',
      'Axar Patel',
      'Kuldeep Yadav',
      'Jasprit Bumrah',
      'Arshdeep Singh',
    ],
    bowlers: [
      'Jasprit Bumrah',
      'Arshdeep Singh',
      'Hardik Pandya',
      'Kuldeep Yadav',
      'Ravindra Jadeja',
      'Axar Patel',
    ],
  },
  Australia: {
    batters: [
      'Travis Head',
      'David Warner',
      'Mitchell Marsh',
      'Glenn Maxwell',
      'Marcus Stoinis',
      'Tim David',
      'Matthew Wade',
      'Pat Cummins',
      'Mitchell Starc',
      'Adam Zampa',
      'Josh Hazlewood',
    ],
    bowlers: [
      'Mitchell Starc',
      'Josh Hazlewood',
      'Pat Cummins',
      'Adam Zampa',
      'Marcus Stoinis',
      'Glenn Maxwell',
    ],
  },
};

function getTeamRoster(teamName, fallbackKey) {
  return ROSTERS[teamName] || ROSTERS[fallbackKey];
}

// Per-match mutex to prevent concurrent seq collisions between auto-simulator & admin + Bowl
const matchLocks = new Map();

function withMatchLock(matchId, fn) {
  const prev = matchLocks.get(matchId) || Promise.resolve();
  const next = prev.then(fn, fn);
  matchLocks.set(
    matchId,
    next.finally(() => {
      if (matchLocks.get(matchId) === next) {
        matchLocks.delete(matchId);
      }
    })
  );
  return next;
}

/**
 * Reconstruct exact delivery state from persisted balls in the current innings.
 */
function deriveNextBallState(match, inningsBalls, lastSeq) {
  const innings = Number(match.current_innings) || 1;
  const battingTeam = innings === 1 ? match.team_a : match.team_b;
  const bowlingTeam = innings === 1 ? match.team_b : match.team_a;

  const battingRoster = getTeamRoster(battingTeam, 'India').batters;
  const bowlingRoster = getTeamRoster(bowlingTeam, 'Australia').bowlers;

  let striker = battingRoster[0];
  let nonStriker = battingRoster[1];
  let nextBatterIdx = 2;
  let wickets = 0;
  let overNum = 0;
  let legalBallsInOver = 0;

  for (const b of inningsBalls) {
    const runs = Number(b.runs) || 0;
    const isExtra = Boolean(b.is_extra);
    const isWicket = Boolean(b.is_wicket);

    if (isWicket) {
      wickets += 1;
      if (nextBatterIdx < battingRoster.length) {
        striker = battingRoster[nextBatterIdx++];
      }
    } else if (!isExtra && runs % 2 === 1) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    if (!isExtra) {
      legalBallsInOver += 1;
      if (legalBallsInOver === 6) {
        overNum += 1;
        legalBallsInOver = 0;
        [striker, nonStriker] = [nonStriker, striker];
      }
    }
  }

  const bowler = bowlingRoster[overNum % bowlingRoster.length];

  return {
    seq: lastSeq + 1,
    innings,
    over_num: overNum,
    legalBallsInOver,
    wickets,
    striker,
    nonStriker,
    bowler,
  };
}

/**
 * Generate a realistic T20 delivery outcome.
 */
function rollDeliveryOutcome() {
  const r = Math.random();
  if (r < 0.055) {
    return { runs: 0, is_wicket: true, is_extra: false, extra_type: null };
  }
  if (r < 0.11) {
    const isNoBall = Math.random() < 0.3;
    return {
      runs: isNoBall && Math.random() < 0.25 ? 2 : 1,
      is_wicket: false,
      is_extra: true,
      extra_type: isNoBall ? 'noball' : 'wide',
    };
  }
  if (r < 0.36) {
    return { runs: 0, is_wicket: false, is_extra: false, extra_type: null };
  }
  if (r < 0.68) {
    return { runs: 1, is_wicket: false, is_extra: false, extra_type: null };
  }
  if (r < 0.8) {
    return { runs: 2, is_wicket: false, is_extra: false, extra_type: null };
  }
  if (r < 0.82) {
    return { runs: 3, is_wicket: false, is_extra: false, extra_type: null };
  }
  if (r < 0.94) {
    return { runs: 4, is_wicket: false, is_extra: false, extra_type: null };
  }
  return { runs: 6, is_wicket: false, is_extra: false, extra_type: null };
}

/**
 * Settle predictions for a completed over inside a database transaction.
 * Exact bucket match = 10 pts, adjacent bucket = 3 pts, otherwise 0 pts.
 */
async function settleOverPredictions(client, matchId, innings, overNum) {
  const sumRes = await client.query(
    `SELECT COALESCE(SUM(runs), 0)::int AS total_runs
     FROM balls
     WHERE match_id = $1 AND innings = $2 AND over_num = $3`,
    [matchId, innings, overNum]
  );

  const totalRuns = Number(sumRes.rows[0]?.total_runs ?? 0);
  const actualBucket = getBucketForRuns(totalRuns);
  const actualIdx = BUCKETS.indexOf(actualBucket);

  const pendingRes = await client.query(
    `SELECT id, user_id, bucket
     FROM predictions
     WHERE match_id = $1 AND innings = $2 AND over_num = $3 AND points_awarded IS NULL
     FOR UPDATE`,
    [matchId, innings, overNum]
  );

  const settled = [];
  for (const pred of pendingRes.rows) {
    const predIdx = BUCKETS.indexOf(pred.bucket);
    const diff = Math.abs(actualIdx - predIdx);
    const awarded = diff === 0 ? 10 : diff === 1 ? 3 : 0;

    await client.query(
      'UPDATE predictions SET points_awarded = $1 WHERE id = $2',
      [awarded, pred.id]
    );

    if (awarded > 0) {
      await client.query(
        'UPDATE users SET points = points + $1 WHERE id = $2',
        [awarded, pred.user_id]
      );
    }

    settled.push({
      prediction_id: pred.id,
      user_id: pred.user_id,
      predicted: pred.bucket,
      actual: actualBucket,
      points_awarded: awarded,
    });
  }

  return {
    innings,
    over_num: overNum,
    total_runs: totalRuns,
    actual_bucket: actualBucket,
    settled,
  };
}

/**
 * Generates, persists, and broadcasts the next ball for a match immediately (<100ms).
 * AI commentary runs asynchronously afterward and emits `commentary_update`.
 */
export async function generateNextBall(matchId, broadcastToMatch) {
  return withMatchLock(matchId, async () => {
    const client = await pool.connect();
    let insertedBall = null;
    let match = null;
    let settlementResult = null;
    let matchMetaUpdate = null;

    try {
      await client.query('BEGIN');

      const matchRes = await client.query(
        'SELECT id, team_a, team_b, status, current_innings FROM matches WHERE id = $1 FOR UPDATE',
        [matchId]
      );
      if (matchRes.rowCount === 0) {
        await client.query('ROLLBACK');
        const err = new Error(`Match '${matchId}' not found`);
        err.status = 404;
        throw err;
      }

      match = matchRes.rows[0];
      const currentInnings = Number(match.current_innings) || 1;

      const seqRes = await client.query(
        'SELECT COALESCE(MAX(seq), 0)::int AS max_seq FROM balls WHERE match_id = $1',
        [matchId]
      );
      const lastSeq = Number(seqRes.rows[0]?.max_seq ?? 0);

      const inningsBallsRes = await client.query(
        `SELECT seq, innings, over_num, ball_in_over, runs, is_wicket, is_extra, batter, bowler
         FROM balls
         WHERE match_id = $1 AND innings = $2
         ORDER BY seq ASC`,
        [matchId, currentInnings]
      );

      // If match already completed, return null smoothly without crashing auto-sim
      if (match.status === 'COMPLETED') {
        await client.query('COMMIT');
        return { ball: null, completed: true };
      }

      const state = deriveNextBallState(match, inningsBallsRes.rows, lastSeq);
      const outcome = rollDeliveryOutcome();

      // Only increment legal ball count (1 to 6) when is_extra is false
      const ballInOver = outcome.is_extra
        ? state.legalBallsInOver
        : state.legalBallsInOver + 1;

      const draftBall = {
        match_id: matchId,
        seq: state.seq,
        innings: state.innings,
        over_num: state.over_num,
        ball_in_over: ballInOver,
        runs: outcome.runs,
        is_wicket: outcome.is_wicket,
        is_extra: outcome.is_extra,
        extra_type: outcome.extra_type,
        batter: state.striker,
        bowler: state.bowler,
      };

      const fallbackCommentary = generateFallbackCommentary(draftBall);

      const insertRes = await client.query(
        `INSERT INTO balls (
           match_id, seq, innings, over_num, ball_in_over,
           runs, is_wicket, is_extra, batter, bowler, commentary
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING id, match_id, seq, innings, over_num, ball_in_over,
                   runs, is_wicket, is_extra, batter, bowler, commentary, created_at`,
        [
          matchId,
          draftBall.seq,
          draftBall.innings,
          draftBall.over_num,
          draftBall.ball_in_over,
          draftBall.runs,
          draftBall.is_wicket,
          draftBall.is_extra,
          draftBall.batter,
          draftBall.bowler,
          fallbackCommentary,
        ]
      );

      insertedBall = insertRes.rows[0];

      // Settle over predictions immediately when the 6th legal ball completes
      if (!outcome.is_extra && ballInOver === 6) {
        settlementResult = await settleOverPredictions(
          client,
          matchId,
          draftBall.innings,
          draftBall.over_num
        );
      }

      // Check innings transition (10 wickets or 20 overs completed)
      const totalWicketsNow =
        state.wickets + (outcome.is_wicket ? 1 : 0);
      const inningsFinished =
        totalWicketsNow >= 10 ||
        (!outcome.is_extra &&
          ballInOver === 6 &&
          draftBall.over_num + 1 >= MAX_OVERS_PER_INNINGS);

      if (inningsFinished) {
        if (currentInnings === 1) {
          await client.query(
            'UPDATE matches SET current_innings = 2 WHERE id = $1',
            [matchId]
          );
          matchMetaUpdate = { current_innings: 2, status: 'LIVE' };
        } else {
          await client.query(
            "UPDATE matches SET status = 'COMPLETED' WHERE id = $1",
            [matchId]
          );
          matchMetaUpdate = { current_innings: currentInnings, status: 'COMPLETED' };
        }
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    // 1. Broadcast live ball immediately (<100ms)
    if (insertedBall && typeof broadcastToMatch === 'function') {
      broadcastToMatch(matchId, {
        type: 'ball',
        ...insertedBall,
      });

      if (settlementResult) {
        broadcastToMatch(matchId, {
          type: 'prediction_settled',
          match_id: matchId,
          ...settlementResult,
        });
      }

      if (matchMetaUpdate) {
        broadcastToMatch(matchId, {
          type: 'match_update',
          match_id: matchId,
          ...matchMetaUpdate,
        });
      }
    }

    // 2. Non-blocking async Gemini Flash commentary upgrade
    if (insertedBall) {
      const ballForAi = { ...insertedBall };
      const matchForAi = { ...match };

      setImmediate(async () => {
        try {
          const aiCommentary = await generateAICommentary(
            ballForAi,
            matchForAi
          );
          if (!aiCommentary) return;

          await pool.query(
            'UPDATE balls SET commentary = $1 WHERE match_id = $2 AND seq = $3',
            [aiCommentary, matchId, ballForAi.seq]
          );

          if (typeof broadcastToMatch === 'function') {
            broadcastToMatch(matchId, {
              type: 'commentary_update',
              match_id: matchId,
              seq: ballForAi.seq,
              commentary: aiCommentary,
            });
          }
        } catch (err) {
          console.warn(
            '[simulator] Async commentary update failed:',
            err.message
          );
        }
      });
    }

    return {
      ball: insertedBall,
      settlement: settlementResult,
      matchUpdate: matchMetaUpdate,
    };
  });
}

/**
 * Starts the 4-second auto-simulator interval for matchId = 'demo'.
 */
export function startAutoSimulator(broadcastToMatch) {
  const enabled = process.env.ENABLE_SIMULATOR !== 'false';
  if (!enabled) {
    console.log('[simulator] Auto-simulator disabled via ENABLE_SIMULATOR=false');
    return null;
  }

  const intervalMs = Math.max(
    1000,
    Number(process.env.SIMULATOR_INTERVAL_MS) || 4000
  );

  let tickInFlight = false;
  const timer = setInterval(async () => {
    if (tickInFlight) return;
    tickInFlight = true;
    try {
      await generateNextBall('demo', broadcastToMatch);
    } catch (err) {
      console.error('[simulator] Auto-bowl error:', err.message);
    } finally {
      tickInFlight = false;
    }
  }, intervalMs);

  console.log(
    `[simulator] Auto-simulator running for match 'demo' every ${intervalMs}ms`
  );
  return timer;
}
