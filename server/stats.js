/**
 * Deterministic cricket match statistics calculator.
 * Computes exact live totals from persisted ball rows so AI Q&A
 * receives verified numbers and never has to guess.
 */

export function formatOvers(legalBalls) {
  const completed = Math.floor(legalBalls / 6);
  const ballsInCurrent = legalBalls % 6;
  return `${completed}.${ballsInCurrent}`;
}

export function getBucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function computeInningsStats(balls) {
  let totalRuns = 0;
  let wickets = 0;
  let legalBalls = 0;
  let extras = 0;
  let fours = 0;
  let sixes = 0;

  const batterMap = new Map();
  const bowlerMap = new Map();
  const overMap = new Map();

  for (const ball of balls) {
    const runs = Number(ball.runs) || 0;
    const isExtra = Boolean(ball.is_extra);
    const isWicket = Boolean(ball.is_wicket);
    const overNum = Number(ball.over_num) || 0;

    totalRuns += runs;
    if (isWicket) wickets += 1;
    if (isExtra) {
      extras += 1;
    } else {
      legalBalls += 1;
    }
    if (!isExtra && runs === 4) fours += 1;
    if (!isExtra && runs === 6) sixes += 1;

    // Over aggregation
    if (!overMap.has(overNum)) {
      overMap.set(overNum, {
        over_num: overNum,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        extras: 0,
      });
    }
    const overEntry = overMap.get(overNum);
    overEntry.runs += runs;
    if (isWicket) overEntry.wickets += 1;
    if (isExtra) overEntry.extras += 1;
    else overEntry.legalBalls += 1;

    // Batter aggregation
    if (!batterMap.has(ball.batter)) {
      batterMap.set(ball.batter, {
        name: ball.batter,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        out: false,
      });
    }
    const batter = batterMap.get(ball.batter);
    if (!isExtra) {
      batter.runs += runs;
      batter.balls += 1;
      if (runs === 4) batter.fours += 1;
      if (runs === 6) batter.sixes += 1;
    }
    if (isWicket) {
      batter.out = true;
    }

    // Bowler aggregation
    if (!bowlerMap.has(ball.bowler)) {
      bowlerMap.set(ball.bowler, {
        name: ball.bowler,
        legalBalls: 0,
        runsConceded: 0,
        wickets: 0,
        extras: 0,
      });
    }
    const bowler = bowlerMap.get(ball.bowler);
    bowler.runsConceded += runs;
    if (isExtra) {
      bowler.extras += 1;
    } else {
      bowler.legalBalls += 1;
    }
    if (isWicket) {
      bowler.wickets += 1;
    }
  }

  const overs = formatOvers(legalBalls);
  const runRate =
    legalBalls > 0 ? Number(((totalRuns / legalBalls) * 6).toFixed(2)) : 0;

  const batterStats = Array.from(batterMap.values()).map((b) => ({
    ...b,
    strikeRate:
      b.balls > 0 ? Number(((b.runs / b.balls) * 100).toFixed(2)) : 0,
  }));

  const bowlerStats = Array.from(bowlerMap.values()).map((bw) => ({
    name: bw.name,
    overs: formatOvers(bw.legalBalls),
    legalBalls: bw.legalBalls,
    runsConceded: bw.runsConceded,
    wickets: bw.wickets,
    extras: bw.extras,
    economy:
      bw.legalBalls > 0
        ? Number(((bw.runsConceded / bw.legalBalls) * 6).toFixed(2))
        : 0,
  }));

  const overTotals = Array.from(overMap.values()).sort(
    (a, b) => a.over_num - b.over_num
  );

  const lastOverRuns =
    overTotals.length > 0 ? overTotals[overTotals.length - 1].runs : 0;

  return {
    totalRuns,
    wickets,
    legalBalls,
    extras,
    fours,
    sixes,
    overs,
    runRate,
    lastOverRuns,
    batterStats,
    bowlerStats,
    overTotals,
  };
}

export function computeMatchSnapshot(match, allBalls) {
  const currentInnings = Number(match.current_innings) || 1;
  const currentInningsBalls = allBalls.filter(
    (b) => Number(b.innings) === currentInnings
  );
  const innings1Balls = allBalls.filter((b) => Number(b.innings) === 1);
  const innings2Balls = allBalls.filter((b) => Number(b.innings) === 2);

  const currentStats = computeInningsStats(currentInningsBalls);
  const battingTeam = currentInnings === 1 ? match.team_a : match.team_b;
  const bowlingTeam = currentInnings === 1 ? match.team_b : match.team_a;

  const recentBalls = allBalls.slice(-10).map((b) => ({
    seq: b.seq,
    innings: b.innings,
    over: `${b.over_num}.${b.ball_in_over}`,
    runs: b.runs,
    is_wicket: b.is_wicket,
    is_extra: b.is_extra,
    batter: b.batter,
    bowler: b.bowler,
    commentary: b.commentary,
  }));

  const lastBall = allBalls.length > 0 ? allBalls[allBalls.length - 1] : null;
  const lastWicket =
    [...allBalls].reverse().find((b) => Boolean(b.is_wicket)) || null;

  return {
    match: {
      id: match.id,
      team_a: match.team_a,
      team_b: match.team_b,
      status: match.status,
      current_innings: currentInnings,
      battingTeam,
      bowlingTeam,
    },
    totalRuns: currentStats.totalRuns,
    wickets: currentStats.wickets,
    overs: currentStats.overs,
    legalBalls: currentStats.legalBalls,
    runRate: currentStats.runRate,
    extras: currentStats.extras,
    fours: currentStats.fours,
    sixes: currentStats.sixes,
    lastOverRuns: currentStats.lastOverRuns,
    batterStats: currentStats.batterStats,
    bowlerStats: currentStats.bowlerStats,
    overTotals: currentStats.overTotals,
    inningsSummary: {
      innings1:
        innings1Balls.length > 0
          ? {
              team: match.team_a,
              totalRuns: computeInningsStats(innings1Balls).totalRuns,
              wickets: computeInningsStats(innings1Balls).wickets,
              overs: computeInningsStats(innings1Balls).overs,
            }
          : null,
      innings2:
        innings2Balls.length > 0
          ? {
              team: match.team_b,
              totalRuns: computeInningsStats(innings2Balls).totalRuns,
              wickets: computeInningsStats(innings2Balls).wickets,
              overs: computeInningsStats(innings2Balls).overs,
            }
          : null,
    },
    lastBall: lastBall
      ? {
          seq: lastBall.seq,
          innings: lastBall.innings,
          over: `${lastBall.over_num}.${lastBall.ball_in_over}`,
          runs: lastBall.runs,
          is_wicket: lastBall.is_wicket,
          is_extra: lastBall.is_extra,
          batter: lastBall.batter,
          bowler: lastBall.bowler,
        }
      : null,
    lastWicket: lastWicket
      ? {
          innings: lastWicket.innings,
          over: `${lastWicket.over_num}.${lastWicket.ball_in_over}`,
          batter: lastWicket.batter,
          bowler: lastWicket.bowler,
        }
      : null,
    recentBalls,
  };
}
