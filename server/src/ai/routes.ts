import type { FastifyInstance } from 'fastify';
import type { Summary } from '../../../shared/types.js';
import type { Auth } from '../auth.js';
import type { Db } from '../db.js';
import { HttpError, fields, text } from '../http.js';
import type { MatchEngine } from '../match/engine.js';
import { RateLimiter } from '../ratelimit.js';
import { type ById, requireMatch } from '../routes/matches.js';
import { askMatch } from './ask.js';
import type { Llm } from './llm.js';

export function aiRoutes(app: FastifyInstance, db: Db, engine: MatchEngine, auth: Auth, llm: Llm): void {
  // Protects the AI quota from one enthusiastic fan.
  const limiter = new RateLimiter(10, 30_000);

  app.post<ById>('/api/matches/:id/ask', async (request, reply) => {
    const user = auth.user(request);
    requireMatch(request.params.id);
    const wait = limiter.hit(String(user.id));
    if (wait) {
      reply.header('retry-after', wait);
      throw new HttpError(429, `Too many questions. Try again in ${wait}s.`, 'RATE_LIMITED');
    }
    const question = text(fields(request.body).question, 'question', 2, 200);
    const scorecard = engine.card;
    const last = engine.ballsSince(engine.snapshot().lastSeq - 1)[0] ?? null;
    return askMatch(question, { scorecard, lastBall: last?.cycle === scorecard.cycle ? last : null }, llm);
  });

  app.get<ById>('/api/matches/:id/summaries', async (request) => {
    requireMatch(request.params.id);
    const rows = await db.query<{ data: Summary }>(
      'SELECT data FROM summaries WHERE match_id = $1 ORDER BY cycle DESC, innings DESC LIMIT 4',
      [request.params.id],
    );
    return { summaries: rows.map((row) => row.data) };
  });
}
