import type { FastifyInstance } from 'fastify';
import type { ChatMessage } from '../../../shared/types.js';
import type { Llm } from '../ai/llm.js';
import type { Auth } from '../auth.js';
import type { Db } from '../db.js';
import { HttpError, fields, text } from '../http.js';
import { RateLimiter } from '../ratelimit.js';
import type { Hub } from '../realtime/hub.js';
import { type ById, requireMatch } from '../routes/matches.js';
import { isAbusive } from './moderation.js';

const COLUMNS = `id, match_id AS "matchId", user_id AS "userId", name, text,
  (EXTRACT(EPOCH FROM created_at) * 1000)::float8 AS ts`;

export function chatRoutes(app: FastifyInstance, db: Db, hub: Hub, auth: Auth, llm: Llm): void {
  // 5 messages per 10 seconds, per fan, per match.
  const limiter = new RateLimiter(5, 10_000);

  app.get<ById>('/api/matches/:id/chat', async (request) => {
    requireMatch(request.params.id);
    const rows = await db.query<Omit<ChatMessage, 'type'>>(
      `SELECT ${COLUMNS} FROM chat_messages WHERE match_id = $1 ORDER BY id DESC LIMIT 50`,
      [request.params.id],
    );
    return { messages: rows.reverse().map((row) => ({ type: 'chat', ...row })) };
  });

  app.post<ById>('/api/matches/:id/chat', async (request, reply) => {
    const user = auth.user(request);
    const matchId = request.params.id;
    requireMatch(matchId);

    // Checked before moderation, so a spammer cannot burn the AI quota.
    const wait = limiter.hit(`${matchId}:${user.id}`);
    if (wait) {
      reply.header('retry-after', wait);
      throw new HttpError(429, `Slow down. Try again in ${wait}s.`, 'RATE_LIMITED');
    }

    const message = text(fields(request.body).text, 'text', 1, 280);
    if (await isAbusive(message, llm)) {
      throw new HttpError(422, 'That message breaks the chat rules', 'BLOCKED');
    }

    const [row] = await db.query<Omit<ChatMessage, 'type'>>(
      `INSERT INTO chat_messages (match_id, user_id, name, text) VALUES ($1, $2, $3, $4) RETURNING ${COLUMNS}`,
      [matchId, user.id, user.name, message],
    );
    const saved: ChatMessage = { type: 'chat', ...row! };
    hub.publish(matchId, saved);
    reply.code(201);
    return { message: saved };
  });
}
