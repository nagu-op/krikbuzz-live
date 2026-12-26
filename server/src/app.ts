import Fastify, { type FastifyInstance } from 'fastify';
import { Auth, authRoutes, seedAdmin } from './auth.js';
import type { Config } from './config.js';
import { openDb } from './db.js';
import { HttpError } from './http.js';

export interface App {
  server: FastifyInstance;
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

  server.get('/api/health', async () => ({ status: 'ok' }));
  authRoutes(server, db, auth);

  return {
    server,
    start() {},
    async close() {
      await server.close();
      await db.close();
    },
  };
}
