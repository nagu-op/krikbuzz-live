// Over predictions: locking, scoring and the leaderboard.
import type { FastifyInstance } from 'fastify';
import type { Bucket, LeaderboardRow, Prediction, Scorecard } from '../../shared/types.js';
import type { Auth } from './auth.js';
import { bucketOf } from './cricket/scorecard.js';
import type { Db } from './db.js';
import { HttpError, fields } from './http.js';
import { MATCH_ID, type MatchEngine, type OverEnd } from './match/engine.js';
import { type ById, requireMatch } from './routes/matches.js';

const BUCKETS: Bucket[] = ['0-5', '6-10', '11+'];

/** 10 for the right bucket, 3 for the one next to it, otherwise 0. */
export function pointsFor(predicted: Bucket, runs: number): number {
  const distance = Math.abs(BUCKETS.indexOf(predicted) - BUCKETS.indexOf(bucketOf(runs)));
  return distance === 0 ? 10 : distance === 1 ? 3 : 0;
}

/** Scores every prediction for a finished over. Safe to run twice: only unscored rows change. */
export async function scoreOver(db: Db, over: OverEnd): Promise<void> {
  for (const bucket of BUCKETS) {
    await db.query(
      `UPDATE predictions SET points = $1
       WHERE match_id = $2 AND cycle = $3 AND innings = $4 AND over_no = $5 AND bucket = $6 AND points IS NULL`,
      [pointsFor(bucket, over.runs), MATCH_ID, over.cycle, over.innings, over.over, bucket],
    );
  }
}

/** Overs that will never be bowled (the innings ended early) earn nothing. */
export async function voidInnings(db: Db, cycle: number, innings: number): Promise<void> {
  await db.query(
    'UPDATE predictions SET points = 0 WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND points IS NULL',
    [MATCH_ID, cycle, innings],
  );
}

/** After a restart, score any over that finished just before the server stopped. */
export async function settleFromScorecard(db: Db, scorecard: Scorecard): Promise<void> {
  for (const card of scorecard.innings) {
    const finished = card.complete ? card.overRuns.length : Math.floor(card.legalBalls / 6);
    for (let over = 1; over <= finished; over += 1) {
      await scoreOver(db, { cycle: scorecard.cycle, innings: card.innings, over, runs: card.overRuns[over - 1] ?? 0 });
    }
    if (card.complete) await voidInnings(db, scorecard.cycle, card.innings);
  }
}

export async function leaderboard(db: Db): Promise<LeaderboardRow[]> {
  const rows = await db.query<Omit<LeaderboardRow, 'rank'>>(
    `SELECT u.id AS "userId", u.name,
            COALESCE(SUM(p.points), 0)::int AS points,
            COUNT(*)::int AS predictions,
            COUNT(*) FILTER (WHERE p.points = 10)::int AS exact
     FROM predictions p JOIN users u ON u.id = p.user_id
     WHERE p.match_id = $1
     GROUP BY u.id, u.name
     ORDER BY points DESC, exact DESC, u.id
     LIMIT 50`,
    [MATCH_ID],
  );
  return rows.map((row, index) => ({ rank: index + 1, ...row }));
}

export function predictionRoutes(app: FastifyInstance, db: Db, engine: MatchEngine, auth: Auth): void {
  app.post<ById>('/api/matches/:id/predictions', async (request, reply) => {
    const user = auth.user(request);
    requireMatch(request.params.id);
    const body = fields(request.body);
    const { innings, over, bucket } = body;
    const overs = engine.card.oversPerInnings;

    if (innings !== 1 && innings !== 2) throw new HttpError(400, 'innings must be 1 or 2');
    if (typeof over !== 'number' || !Number.isInteger(over) || over < 1 || over > overs) {
      throw new HttpError(400, `over must be a whole number from 1 to ${overs}`);
    }
    if (!BUCKETS.includes(bucket as Bucket)) throw new HttpError(400, `bucket must be one of ${BUCKETS.join(', ')}`);

    // The server decides what has started, using its own state and clock. Nothing from the client is trusted.
    const now = engine.position();
    const open = engine.predictionTarget();
    const cycle = body.cycle === undefined ? now.cycle : Number(body.cycle);
    const isOpenTarget = cycle === open.cycle && innings === open.innings && over === open.over;
    const started = innings < now.innings || (innings === now.innings && over <= now.over);
    const inningsOver = engine.card.innings.find((i) => i.innings === innings)?.complete ?? false;
    if (!isOpenTarget && (cycle !== now.cycle || started || inningsOver)) {
      throw new HttpError(409, 'Predictions for that over are locked', 'OVER_LOCKED');
    }

    // The unique constraint makes "one prediction per fan per over" true even for simultaneous requests.
    const rows = await db.query(
      `INSERT INTO predictions (match_id, cycle, innings, over_no, user_id, bucket) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (match_id, cycle, innings, over_no, user_id) DO NOTHING RETURNING id`,
      [MATCH_ID, cycle, innings, over, user.id, bucket],
    );
    if (rows.length === 0) throw new HttpError(409, 'You have already predicted that over', 'DUPLICATE');

    reply.code(201);
    return { prediction: { cycle, innings, over, bucket, points: null } };
  });

  app.get<ById>('/api/matches/:id/predictions/me', async (request) => {
    const user = auth.user(request);
    requireMatch(request.params.id);
    const predictions = await db.query<Prediction>(
      `SELECT cycle, innings, over_no AS over, bucket, points FROM predictions
       WHERE match_id = $1 AND user_id = $2 ORDER BY id DESC LIMIT 20`,
      [MATCH_ID, user.id],
    );
    return { predictions };
  });

  app.get<ById>('/api/matches/:id/leaderboard', async (request) => {
    requireMatch(request.params.id);
    return { leaderboard: await leaderboard(db) };
  });
}
