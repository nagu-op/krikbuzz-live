// One line of commentary per ball. Runs after the ball has already been sent, so it can never
// slow the live feed. If the AI is unavailable or says something unsupported, a template is used.
import type { Ball } from '../../../shared/types.js';
import { VARIANTS } from '../cricket/simulator.js';
import type { Db } from '../db.js';
import { numbersAreGrounded } from './grounding.js';
import type { Llm } from './llm.js';

export function templateLine(ball: Ball): string {
  const { batter, bowler } = ball;
  const choose = (options: string[]) => options[ball.index % options.length]!;

  if (ball.wicket) {
    if (ball.wicket.kind === 'run out') return `Run out! ${ball.wicket.player} is caught short.`;
    return choose([
      `Wicket! ${bowler} strikes and ${ball.wicket.player} is out ${ball.wicket.kind}.`,
      `Gone! ${ball.wicket.player} falls, ${ball.wicket.kind} off ${bowler}.`,
    ]);
  }
  if (ball.extraType === 'wide') return `Wide from ${bowler}, one extra to ${ball.battingTeam}.`;
  if (ball.extraType === 'noball') return `No ball from ${bowler}, and it adds to the total.`;
  if (ball.extraType === 'legbye') return `Off the pads of ${batter}, they pick up a leg bye.`;
  if (ball.batterRuns === 6) return choose([`SIX! ${batter} sends ${bowler} into the stands.`, `${batter} clears the rope with ease. SIX!`]);
  if (ball.batterRuns === 4) return choose([`FOUR! ${batter} finds the gap off ${bowler}.`, `Cracking shot by ${batter}, all the way to the fence.`]);
  if (ball.batterRuns === 0) return choose([`Dot ball. ${bowler} gives ${batter} nothing to work with.`, `${batter} defends ${bowler} solidly.`]);
  return choose([
    `${batter} works ${bowler} away for ${ball.batterRuns}.`,
    `${ball.batterRuns} to ${batter}, good running.`,
  ]);
}

/** Only what happened on this ball. No history, so there is nothing to make things up about. */
function factsOf(ball: Ball) {
  return {
    overAndBall: `${ball.over - 1}.${ball.ball}`,
    battingTeam: ball.battingTeam,
    batter: ball.batter,
    bowler: ball.bowler,
    runsOffBat: ball.batterRuns,
    extra: ball.extraType,
    extraRuns: ball.extraRuns,
    wicket: ball.wicket,
    scoreAfter: { runs: ball.score.runs, wickets: ball.score.wickets },
  };
}

/** Rejects lines that claim a six, a four or a wicket that did not happen, or use unknown numbers. */
export function isFaithful(line: string, ball: Ball): boolean {
  if (line.length > 200 || line.includes('\n')) return false;
  if (/\bsix(es)?\b/i.test(line) && ball.batterRuns !== 6) return false;
  if (/\bfour\b/i.test(line) && ball.batterRuns !== 4) return false;
  if (!ball.wicket && /\b(wicket|dismissed|caught|lbw|stumped|run out|is out|gone)\b/i.test(line)) return false;
  if (/\b(fifty|hundred|century|hat-?trick)\b/i.test(line)) return false;
  return numbersAreGrounded(line, factsOf(ball));
}

const SYSTEM = `You are a lively cricket commentator.
Write ONE sentence, at most 25 words, about the single delivery in the JSON.
Use only facts in the JSON. Do not mention history, milestones, fielders, shot placement numbers or any number not in the JSON.
Reply with the sentence only.`;

export function createCommentator(db: Db, llm: Llm, overs: number) {
  return async (ball: Ball): Promise<string> => {
    // The demo match repeats every few cycles, so each line only needs generating once.
    const key = `${ball.cycle % VARIANTS}:${overs}:${ball.index}`;
    const [cached] = await db.query<{ text: string }>('SELECT text FROM commentary_cache WHERE key = $1', [key]);
    if (cached) return cached.text;

    const reply = await llm({ system: SYSTEM, user: JSON.stringify(factsOf(ball)), priority: 'low' });
    const line = reply?.replace(/^["']|["']$/g, '');
    if (!line || !isFaithful(line, ball)) return templateLine(ball);

    await db.query('INSERT INTO commentary_cache (key, text) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [key, line]);
    return line;
  };
}
