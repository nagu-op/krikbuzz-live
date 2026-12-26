// Writes AI commentary ahead of time, many balls per request.
// Free AI plans allow only a few hundred requests a day or fewer, but the match bowls a ball every
// few seconds. The demo repeats the same few matches, so each line is written once and stored.
import type { Ball } from '../../../shared/types.js';
import { applyDelivery, emptyScorecard, scoreLine } from '../cricket/scorecard.js';
import { TEAMS, VARIANTS, generateMatch } from '../cricket/simulator.js';
import type { Db } from '../db.js';
import { cacheKey, factsOf, isFaithful } from './commentary.js';
import type { Llm } from './llm.js';

export const BATCH_SIZE = 15;

const SYSTEM = `You are a lively cricket commentator.
You get a JSON array of separate deliveries. For EACH one write ONE sentence of at most 25 words.
Use only the facts of that delivery. Never borrow a name or number from another one, and do not
mention history, milestones or fielders.
Reply with only a JSON array of strings, one per delivery, in the same order.`;

const PLAYERS = TEAMS.flatMap((team) => team.players as readonly string[]);

/** True if the line names a player (in full, or by first or last name) who has no part in this ball. */
export function namesAStranger(line: string, ball: Ball): boolean {
  const involved = [ball.batter, ball.nonStriker, ball.bowler, ball.wicket?.player].join(' ').split(' ');
  return PLAYERS.flatMap((name) => name.split(' ')).some(
    (part) => !involved.includes(part) && new RegExp(`\\b${part}\\b`).test(line),
  );
}

/** Every ball of one match, with the same totals the live engine will produce. */
export function ballsOf(variant: number, overs: number): Ball[] {
  const scorecard = emptyScorecard(variant, overs);
  return generateMatch(variant, overs).map((delivery, index) => {
    applyDelivery(scorecard, delivery);
    return {
      ...delivery,
      type: 'ball',
      matchId: '',
      seq: 0,
      cycle: variant,
      index,
      runs: delivery.batterRuns + delivery.extraRuns,
      ts: 0,
      score: scoreLine(scorecard, delivery.innings),
      commentary: null,
    };
  });
}

function parseLines(reply: string): unknown[] {
  try {
    // Models often wrap JSON in a code fence, so take the outermost array.
    const parsed = JSON.parse(reply.slice(reply.indexOf('['), reply.lastIndexOf(']') + 1));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Asks for one batch of lines and stores the ones that pass the checks. */
export async function writeBatch(db: Db, llm: Llm, overs: number, balls: Ball[]): Promise<'ok' | 'unavailable'> {
  const reply = await llm({
    system: SYSTEM,
    user: JSON.stringify(balls.map(factsOf)),
    priority: 'low',
    maxTokens: 3000,
    timeoutMs: 30_000,
  });
  if (!reply) return 'unavailable';

  const lines = parseLines(reply);
  // A short or long reply means lines may be shifted onto the wrong balls, so drop the lot.
  if (lines.length !== balls.length) return 'ok';

  for (const [i, ball] of balls.entries()) {
    const line = lines[i];
    if (typeof line !== 'string' || !isFaithful(line, ball) || namesAStranger(line, ball)) continue;
    await db.query('INSERT INTO commentary_cache (key, text) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING', [
      cacheKey(ball, overs),
      line,
    ]);
  }
  return 'ok';
}

export interface WriterOptions {
  overs: number;
  /** Requests this job may use in a day; the rest of the quota is left for fans. */
  perDay: number;
  /** Where the live match is now, so the balls about to be bowled are written first. */
  position(): { cycle: number; index: number };
  everyMs?: number;
}

/** Runs in the background until every line of every match is stored. */
export function startWriter(db: Db, llm: Llm, options: WriterOptions): () => Promise<void> {
  const { overs, perDay, position, everyMs = 20_000 } = options;
  const matches = Array.from({ length: VARIANTS }, (_, variant) => ballsOf(variant, overs));
  const tried = new Set<string>();
  let used = 0;
  let day = Date.now();
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  let current: Promise<unknown> = Promise.resolve();

  const step = async (): Promise<number | null> => {
    if (Date.now() - day > 86_400_000) [used, day] = [0, Date.now()];
    if (used >= perDay) return 3_600_000;

    const stored = await db.query<{ key: string }>('SELECT key FROM commentary_cache');
    const done = new Set(stored.map((row) => row.key));
    const { cycle, index } = position();
    const upcoming = Array.from({ length: VARIANTS + 1 }, (_, ahead) => {
      const balls = matches[(cycle + ahead) % VARIANTS]!;
      return ahead === 0 ? balls.slice(index) : balls;
    }).flat();
    const wanted = upcoming.filter((ball) => !done.has(cacheKey(ball, overs)));
    if (wanted.length === 0) return null;

    // Lines that were rejected are retried only after everything else has had a turn.
    let batch = wanted.filter((ball) => !tried.has(cacheKey(ball, overs))).slice(0, BATCH_SIZE);
    if (batch.length === 0) {
      tried.clear();
      batch = wanted.slice(0, BATCH_SIZE);
    }

    used += 1;
    if ((await writeBatch(db, llm, overs, batch)) === 'unavailable') return 15 * 60_000;
    for (const ball of batch) tried.add(cacheKey(ball, overs));
    return everyMs;
  };

  const tick = () => {
    current = step()
      .catch((error) => {
        console.error('commentary writer failed', error);
        return 15 * 60_000;
      })
      .then((wait) => {
        if (!stopped && wait !== null) timer = setTimeout(tick, wait);
      });
  };
  timer = setTimeout(tick, 0);

  return async () => {
    stopped = true;
    clearTimeout(timer);
    await current;
  };
}
