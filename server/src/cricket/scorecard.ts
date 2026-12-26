// Pure cricket rules: no database, no network. Feed deliveries in order, get a scorecard out.
import type { Bucket, Delivery, InningsCard, InningsNo, PredictionTarget, ScoreLine, Scorecard } from '../../../shared/types.js';

export function formatOvers(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

export function runRate(runs: number, legalBalls: number): number {
  return legalBalls === 0 ? 0 : Math.round((runs * 600) / legalBalls) / 100;
}

export function bucketOf(runs: number): Bucket {
  return runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+';
}

export function emptyScorecard(cycle: number, oversPerInnings: number): Scorecard {
  return { cycle, oversPerInnings, innings: [], target: null, result: null };
}

function newInnings(delivery: Delivery): InningsCard {
  return {
    innings: delivery.innings,
    battingTeam: delivery.battingTeam,
    bowlingTeam: delivery.bowlingTeam,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    runRate: 0,
    extras: 0,
    batters: [],
    bowlers: [],
    overRuns: [],
    fallOfWickets: [],
    complete: false,
  };
}

function batter(card: InningsCard, name: string) {
  let line = card.batters.find((b) => b.name === name);
  if (!line) {
    line = { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false, dismissal: 'not out' };
    card.batters.push(line);
  }
  return line;
}

function bowler(card: InningsCard, name: string) {
  let line = card.bowlers.find((b) => b.name === name);
  if (!line) {
    line = { name, balls: 0, runs: 0, wickets: 0 };
    card.bowlers.push(line);
  }
  return line;
}

export function applyDelivery(scorecard: Scorecard, delivery: Delivery): InningsCard {
  let card = scorecard.innings.find((i) => i.innings === delivery.innings);
  if (!card) {
    card = newInnings(delivery);
    scorecard.innings.push(card);
  }

  const total = delivery.batterRuns + delivery.extraRuns;
  const striker = batter(card, delivery.batter);
  batter(card, delivery.nonStriker);
  const attack = bowler(card, delivery.bowler);

  card.runs += total;
  card.extras += delivery.extraRuns;
  card.overRuns[delivery.over - 1] = (card.overRuns[delivery.over - 1] ?? 0) + total;
  if (delivery.legal) {
    card.legalBalls += 1;
    attack.balls += 1;
  }

  // A batter does not "face" a wide.
  if (delivery.extraType !== 'wide') striker.balls += 1;
  striker.runs += delivery.batterRuns;
  if (delivery.batterRuns === 4) striker.fours += 1;
  if (delivery.batterRuns === 6) striker.sixes += 1;

  // Byes and leg byes are not charged to the bowler.
  if (delivery.extraType !== 'bye' && delivery.extraType !== 'legbye') attack.runs += total;

  if (delivery.wicket) {
    const out = batter(card, delivery.wicket.player);
    const runOut = delivery.wicket.kind === 'run out';
    out.out = true;
    out.dismissal = runOut ? 'run out' : `${delivery.wicket.kind} b ${delivery.bowler}`;
    card.wickets += 1;
    if (!runOut) attack.wickets += 1;
    card.fallOfWickets.push({ player: out.name, runs: card.runs, overs: formatOvers(card.legalBalls) });
  }

  card.overs = formatOvers(card.legalBalls);
  card.runRate = runRate(card.runs, card.legalBalls);

  const chased = scorecard.target !== null && card.innings === 2 && card.runs >= scorecard.target;
  card.complete = chased || card.wickets >= 10 || card.legalBalls >= scorecard.oversPerInnings * 6;

  if (card.complete && card.innings === 1) scorecard.target = card.runs + 1;
  if (card.complete && card.innings === 2) scorecard.result = resultOf(scorecard, card);
  return card;
}

function resultOf(scorecard: Scorecard, chase: InningsCard): string {
  const target = scorecard.target!;
  if (chase.runs >= target) {
    const left = 10 - chase.wickets;
    return `${chase.battingTeam} won by ${left} ${left === 1 ? 'wicket' : 'wickets'}`;
  }
  if (chase.runs === target - 1) return 'Match tied';
  const margin = target - 1 - chase.runs;
  return `${chase.bowlingTeam} won by ${margin} ${margin === 1 ? 'run' : 'runs'}`;
}

/** The headline score for the innings being played. */
export function scoreLine(scorecard: Scorecard, innings: InningsNo): ScoreLine {
  const card = scorecard.innings.find((i) => i.innings === innings);
  return {
    runs: card?.runs ?? 0,
    wickets: card?.wickets ?? 0,
    overs: card?.overs ?? '0.0',
    runRate: card?.runRate ?? 0,
    target: innings === 2 ? scorecard.target : null,
  };
}

/** The next over that has not started, which is the one fans are invited to predict. */
export function nextOpenOver(scorecard: Scorecard, at: PredictionTarget): PredictionTarget {
  const { cycle, innings, over } = at;
  const card = scorecard.innings.find((i) => i.innings === innings);
  if (!card?.complete && over < scorecard.oversPerInnings) return { cycle, innings, over: over + 1 };
  return innings === 1 ? { cycle, innings: 2, over: 1 } : { cycle: cycle + 1, innings: 1, over: 1 };
}
