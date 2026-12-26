import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { createCommentator } from './ai/commentary.js';
import { createLlm } from './ai/llm.js';
import { aiRoutes } from './ai/routes.js';
import { summarise } from './ai/summary.js';
import { startWriter } from './ai/writer.js';
import { Auth, authRoutes, seedAdmin } from './auth.js';
import { chatRoutes } from './chat/routes.js';
import type { Config } from './config.js';
import { bucketOf } from './cricket/scorecard.js';
import { openDb } from './db.js';
import { HttpError } from './http.js';
import { MATCH_ID, MatchEngine } from './match/engine.js';
import { predictionRoutes, scoreOver, settleFromScorecard, voidInnings } from './predictions.js';
import { Hub, attachWebSocket } from './realtime/hub.js';
import { matchRoutes } from './routes/matches.js';

export interface App {
  server: FastifyInstance;
  engine: MatchEngine;
  /** Starts the background work (the ball simulator). */
  start(): void;
  close(): Promise<void>;
}

/** Wires everything together. Tests call this too, so they exercise the real app. */
export async function buildApp(config: Config): Promise<App> {
  const db = await openDb(config.databaseUrl, config.dataDir);
  await seedAdmin(db, config.adminEmail, config.adminPassword);
  const auth = new Auth(config.jwtSecret);
  const server = Fastify({ bodyLimit: 16 * 1024, forceCloseConnections: true });

  // Accept an empty body as {}, so "POST with no body" is not an error.
  server.removeContentTypeParser('application/json');
  server.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, done) => {
    try {
      done(null, body ? JSON.parse(body as string) : {});
    } catch {
      done(new HttpError(400, 'Invalid JSON'), undefined);
    }
  });

  // Auth uses bearer tokens and no cookies, so allowing any origin is safe.
  server.addHook('onRequest', async (request, reply) => {
    reply.header('access-control-allow-origin', '*');
    if (request.method === 'OPTIONS') {
      reply
        .header('access-control-allow-headers', 'authorization, content-type')
        .header('access-control-allow-methods', 'GET, POST, OPTIONS')
        .code(204)
        .send();
    }
  });

  server.setErrorHandler((error: Error & { statusCode?: number; code?: string }, _request, reply) => {
    const status = error instanceof HttpError ? error.status : (error.statusCode ?? 500);
    if (status >= 500) console.error(error);
    reply.code(status).send({ error: status >= 500 ? 'Something went wrong' : error.message, code: error.code });
  });

  const llm = createLlm(config);
  const hub = new Hub();
  const commentate = createCommentator(db, config.overs);

  // AI work happens in the background so it never delays a ball. It is tracked so shutdown can wait for it.
  const pending = new Set<Promise<unknown>>();
  const background = (work: Promise<unknown>) => {
    const tracked = work.catch((error) => console.error('background work failed', error)).finally(() => pending.delete(tracked));
    pending.add(tracked);
  };

  const engine: MatchEngine = new MatchEngine(
    db,
    { overs: config.overs, intervalMs: config.ballIntervalMs, retainCycles: config.retainCycles },
    {
      ball: (ball) => {
        hub.publish(MATCH_ID, ball);
        background(
          commentate(ball).then(async (text) => {
            await engine.setCommentary(ball.seq, text);
            hub.publish(MATCH_ID, { type: 'commentary', matchId: MATCH_ID, ballSeq: ball.seq, text });
          }),
        );
      },
      async overEnd(over) {
        await scoreOver(db, over);
        hub.publish(MATCH_ID, { type: 'over', matchId: MATCH_ID, ...over, bucket: bucketOf(over.runs) });
      },
      async inningsEnd(cycle, card) {
        await voidInnings(db, cycle, card.innings);
        background(
          summarise(MATCH_ID, cycle, card, llm).then(async (summary) => {
            await db.query(
              `INSERT INTO summaries (match_id, cycle, innings, data) VALUES ($1, $2, $3, $4)
               ON CONFLICT (match_id, cycle, innings) DO NOTHING`,
              [MATCH_ID, cycle, card.innings, JSON.stringify(summary)],
            );
            hub.publish(MATCH_ID, summary);
          }),
        );
      },
    },
  );
  await engine.load();
  await settleFromScorecard(db, engine.card);
  attachWebSocket(server.server, hub, (matchId, since) => (matchId === MATCH_ID ? engine.ballsSince(since) : null));

  server.get('/api/health', async () => ({ status: 'ok' }));
  authRoutes(server, db, auth);
  matchRoutes(server, engine, auth);
  predictionRoutes(server, db, engine, auth);
  chatRoutes(server, db, hub, auth, llm);
  aiRoutes(server, db, engine, auth, llm);

  // In production the same server also serves the built web app.
  const web = resolve('dist/web');
  if (existsSync(web)) {
    await server.register(fastifyStatic, { root: web });
    server.setNotFoundHandler((request, reply) => {
      if (request.method === 'GET' && !request.url.startsWith('/api/')) return reply.sendFile('index.html');
      return reply.code(404).send({ error: 'Not found' });
    });
  }

  let stopWriter = async () => {};

  return {
    server,
    engine,
    start() {
      engine.start();
      if (config.llmApiKey && config.llmModel) {
        stopWriter = startWriter(db, llm, {
          overs: config.overs,
          perDay: config.llmWriterPerDay,
          position: () => engine.nextBall(),
        });
      }
    },
    async close() {
      await stopWriter();
      await engine.stop();
      await Promise.all(pending);
      hub.close();
      await server.close();
      await db.close();
    },
  };
}
