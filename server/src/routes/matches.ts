import type { FastifyInstance } from 'fastify';
import type { Auth } from '../auth.js';
import { HttpError } from '../http.js';
import { MATCH_ID, type MatchEngine } from '../match/engine.js';

export type ById = { Params: { id: string } };

export function requireMatch(id: string): void {
  if (id !== MATCH_ID) throw new HttpError(404, 'Match not found', 'NO_SUCH_MATCH');
}

export function matchRoutes(app: FastifyInstance, engine: MatchEngine, auth: Auth): void {
  app.get('/api/matches', async () => ({ matches: [engine.matchInfo()] }));

  app.get<ById>('/api/matches/:id', async (request) => {
    requireMatch(request.params.id);
    return engine.snapshot();
  });

  app.get<ById & { Querystring: { since?: string } }>('/api/matches/:id/balls', async (request) => {
    requireMatch(request.params.id);
    const since = Number(request.query.since ?? 0);
    if (!Number.isInteger(since) || since < 0) throw new HttpError(400, 'since must be a whole number, 0 or more');
    return { balls: engine.ballsSince(since) };
  });

  // Admin only: bowl up to one over straight away.
  app.post<ById>('/api/matches/:id/simulate', async (request) => {
    auth.admin(request);
    requireMatch(request.params.id);
    const asked = Number((request.body as { balls?: unknown } | undefined)?.balls ?? 1);
    const count = Number.isInteger(asked) ? Math.min(Math.max(asked, 1), 6) : 1;
    const balls = [];
    for (let i = 0; i < count; i += 1) balls.push(await engine.bowl());
    return { balls };
  });
}
