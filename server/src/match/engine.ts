// Runs the always-live demo match. It owns the current state and is the only place balls are created.
import type { Ball, Delivery, InningsCard, InningsNo, PredictionTarget, Scorecard, Snapshot } from '../../../shared/types.js';
import { applyDelivery, emptyScorecard, nextOpenOver, scoreLine } from '../cricket/scorecard.js';
import { TEAMS, VARIANTS, generateMatch } from '../cricket/simulator.js';
import type { Db } from '../db.js';

export const MATCH_ID = 'demo';
const TITLE = `${TEAMS[0].name} v ${TEAMS[1].name}`;

export interface OverEnd {
  cycle: number;
  innings: InningsNo;
  over: number;
  runs: number;
}

export interface EngineEvents {
  ball(ball: Ball): void;
  overEnd(over: OverEnd): Promise<void>;
  inningsEnd(cycle: number, card: InningsCard): Promise<void>;
}

export interface EngineOptions {
  overs: number;
  intervalMs: number;
  retainCycles: number;
}

export class MatchEngine {
  /** Every retained ball in seq order. Replays are served from here; the database is the durable copy. */
  private log: Ball[] = [];
  private scorecard: Scorecard;
  private script: Delivery[] = [];
  private nextIndex = 0;
  private cycle = 1;
  private lastSeq = 0;
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  /** Chains ball creation so the timer and the admin endpoint can never bowl at the same moment. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private db: Db,
    private options: EngineOptions,
    private events: EngineEvents,
  ) {
    this.scorecard = emptyScorecard(1, options.overs);
  }

  /** Restores state from the database, so a restart carries on where it stopped. */
  async load(): Promise<void> {
    const rows = await this.db.query<{ data: Ball }>('SELECT data FROM balls WHERE match_id = $1 ORDER BY seq', [MATCH_ID]);
    this.log = rows.map((row) => row.data);
    const last = this.log.at(-1);
    this.cycle = last?.cycle ?? 1;
    this.lastSeq = last?.seq ?? 0;
    this.script = generateMatch(this.cycle % VARIANTS, this.options.overs);
    this.nextIndex = last ? last.index + 1 : 0;
    this.scorecard = emptyScorecard(this.cycle, this.options.overs);
    for (const ball of this.log) if (ball.cycle === this.cycle) applyDelivery(this.scorecard, ball);
  }

  get card(): Scorecard {
    return this.scorecard;
  }

  /** Every ball after `since`, in order. */
  ballsSince(since: number): Ball[] {
    // Sequence numbers only ever grow, so binary search for the first one we want.
    let low = 0;
    let high = this.log.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.log[middle]!.seq <= since) low = middle + 1;
      else high = middle;
    }
    return this.log.slice(low);
  }

  /** The place in the looping match of the ball about to be bowled. */
  nextBall(): { cycle: number; index: number } {
    return { cycle: this.cycle, index: this.nextIndex };
  }

  /** Where the latest ball was bowled. over 0 means nothing has been bowled yet. */
  position(): PredictionTarget {
    const last = this.log.at(-1);
    return last ? { cycle: last.cycle, innings: last.innings, over: last.over } : { cycle: this.cycle, innings: 1, over: 0 };
  }

  predictionTarget(): PredictionTarget {
    return nextOpenOver(this.scorecard, this.position());
  }

  matchInfo(): Snapshot['match'] {
    const innings = this.position().innings;
    return {
      id: MATCH_ID,
      title: TITLE,
      teams: [TEAMS[0].name, TEAMS[1].name],
      status: 'live',
      cycle: this.cycle,
      innings,
      score: scoreLine(this.scorecard, innings),
    };
  }

  snapshot(): Snapshot {
    return {
      match: this.matchInfo(),
      scorecard: this.scorecard,
      recentBalls: this.log.slice(-30),
      lastSeq: this.lastSeq,
      predictionTarget: this.predictionTarget(),
    };
  }

  /** Bowls one ball now. */
  bowl(): Promise<Ball> {
    const result = this.queue.then(() => this.bowlNext());
    this.queue = result.catch(() => {});
    return result;
  }

  private async bowlNext(): Promise<Ball> {
    if (this.nextIndex >= this.script.length) await this.startCycle(this.cycle + 1);

    const delivery = this.script[this.nextIndex]!;
    const scorecard = structuredClone(this.scorecard);
    const card = applyDelivery(scorecard, delivery);
    const ball: Ball = {
      ...delivery,
      type: 'ball',
      matchId: MATCH_ID,
      seq: this.lastSeq + 1,
      cycle: this.cycle,
      index: this.nextIndex,
      runs: delivery.batterRuns + delivery.extraRuns,
      ts: Date.now(),
      score: scoreLine(scorecard, delivery.innings),
      commentary: null,
    };

    // Store first, announce second: a fan is never shown a ball that could be lost.
    try {
      await this.db.query('INSERT INTO balls (match_id, seq, cycle, data) VALUES ($1, $2, $3, $4)', [
        MATCH_ID,
        ball.seq,
        ball.cycle,
        JSON.stringify(ball),
      ]);
    } catch (error) {
      // Another copy of the server may have written this seq (hosts overlap them during a deploy).
      // Reload from the database so that the next tick continues from the truth.
      await this.load();
      throw error;
    }

    // No `await` between these lines, so a client joining now sees the ball exactly once.
    this.scorecard = scorecard;
    this.lastSeq = ball.seq;
    this.nextIndex += 1;
    this.log.push(ball);
    this.events.ball(ball);

    const overFinished = card.complete || (ball.legal && card.legalBalls % 6 === 0);
    try {
      if (overFinished) {
        await this.events.overEnd({
          cycle: ball.cycle,
          innings: ball.innings,
          over: ball.over,
          runs: card.overRuns[ball.over - 1] ?? 0,
        });
      }
      if (card.complete) await this.events.inningsEnd(ball.cycle, card);
    } catch (error) {
      console.error('failed to settle an over or innings', error);
    }
    return ball;
  }

  private async startCycle(cycle: number): Promise<void> {
    const oldest = cycle - this.options.retainCycles;
    await this.db.query('DELETE FROM balls WHERE match_id = $1 AND cycle <= $2', [MATCH_ID, oldest]);
    this.log = this.log.filter((ball) => ball.cycle > oldest);
    this.cycle = cycle;
    this.script = generateMatch(cycle % VARIANTS, this.options.overs);
    this.nextIndex = 0;
    this.scorecard = emptyScorecard(cycle, this.options.overs);
  }

  async setCommentary(seq: number, text: string): Promise<void> {
    const ball = this.ballsSince(seq - 1)[0];
    if (ball?.seq === seq) ball.commentary = text;
    await this.db.query(
      `UPDATE balls SET data = jsonb_set(data, '{commentary}', to_jsonb($3::text)) WHERE match_id = $1 AND seq = $2`,
      [MATCH_ID, seq, text],
    );
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    const tick = async () => {
      const began = Date.now();
      try {
        await this.bowl();
      } catch (error) {
        console.error('failed to bowl', error);
      }
      // Subtract the time spent, so the gap between balls stays steady.
      if (this.running) this.timer = setTimeout(tick, Math.max(0, this.options.intervalMs - (Date.now() - began)));
    };
    void tick();
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    await this.queue;
  }
}
