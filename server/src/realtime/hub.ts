// Keeps every connected fan and sends each message to all of them.
import type { Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { Ball, ServerMessage } from '../../../shared/types.js';

/** A client this far behind is cut off. It reconnects with `since` and catches up. */
const MAX_BUFFERED_BYTES = 8 * 1024 * 1024;
const HEARTBEAT_MS = 30_000;

export class Hub {
  private rooms = new Map<string, Set<WebSocket>>();
  private alive = new WeakSet<WebSocket>();
  private heartbeat: NodeJS.Timeout;

  constructor() {
    // Phones often vanish without closing the socket. Ping everyone and drop the silent ones.
    this.heartbeat = setInterval(() => {
      for (const room of this.rooms.values()) {
        for (const socket of room) {
          if (!this.alive.has(socket)) socket.terminate();
          else {
            this.alive.delete(socket);
            socket.ping();
          }
        }
      }
    }, HEARTBEAT_MS);
    this.heartbeat.unref();
  }

  /**
   * Sends the missed balls and then subscribes to live ones.
   * This is fully synchronous, so no live ball can slip in between the two steps:
   * the client gets every ball once, in order, with the replay first.
   */
  join(matchId: string, socket: WebSocket, backlog: Ball[]): void {
    for (const ball of backlog) socket.send(JSON.stringify(ball));

    let room = this.rooms.get(matchId);
    if (!room) this.rooms.set(matchId, (room = new Set()));
    room.add(socket);
    this.alive.add(socket);
    socket.on('pong', () => this.alive.add(socket));
    socket.on('close', () => room.delete(socket));
    socket.on('error', () => socket.terminate());
  }

  publish(matchId: string, message: ServerMessage): void {
    const room = this.rooms.get(matchId);
    if (!room) return;
    // Turn the message into text once, however many fans there are.
    const data = JSON.stringify(message);
    for (const socket of room) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      if (socket.bufferedAmount > MAX_BUFFERED_BYTES) socket.terminate();
      else socket.send(data);
    }
  }

  count(matchId: string): number {
    return this.rooms.get(matchId)?.size ?? 0;
  }

  close(): void {
    clearInterval(this.heartbeat);
    for (const room of this.rooms.values()) for (const socket of room) socket.terminate();
  }
}

/** Handles `/ws?matchId=<id>&since=<seq>`. */
export function attachWebSocket(
  server: Server,
  hub: Hub,
  ballsSince: (matchId: string, since: number) => Ball[] | null,
): void {
  // Clients only listen, so anything larger than a few bytes from them is refused.
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 });

  server.on('upgrade', (request, tcp, head) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (url.pathname !== '/ws') return tcp.destroy();

    sockets.handleUpgrade(request, tcp, head, (socket) => {
      const matchId = url.searchParams.get('matchId') ?? '';
      const since = url.searchParams.get('since');
      // Without `since` the client wants live balls only.
      const from = since === null ? Number.MAX_SAFE_INTEGER : Number(since);
      const backlog = Number.isInteger(from) && from >= 0 ? ballsSince(matchId, from) : null;
      if (backlog === null) return socket.close(1008, 'Unknown match or invalid since');
      hub.join(matchId, socket, backlog);
    });
  });
}
