// Keeps the screen in step with the match: loads a snapshot, then applies live messages to it.
import { useEffect, useRef, useState } from 'react';
import { applyDelivery, emptyScorecard } from '../../server/src/cricket/scorecard';
import type { Ball, ChatMessage, ServerMessage, Snapshot, Summary } from '../../shared/types';
import { api } from './api';

export type Connection = 'connecting' | 'live' | 'reconnecting' | 'offline';

export interface LiveMatch {
  snapshot: Snapshot | null;
  /** Newest first. */
  balls: Ball[];
  chat: ChatMessage[];
  summary: Summary | null;
  connection: Connection;
  /** Goes up whenever an over is scored, so the leaderboard can refresh. */
  overs: number;
  error: string | null;
}

const CACHE_KEY = 'krikbuzz-snapshot';
const FEED_LENGTH = 60;
/** Balls arrive every few seconds, so this much silence means the connection is dead. */
const SILENCE_MS = 10_000;

function cached(): Snapshot | null {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null');
  } catch {
    return null;
  }
}

function withBall(snapshot: Snapshot, ball: Ball): Snapshot {
  const scorecard =
    ball.cycle === snapshot.scorecard.cycle
      ? structuredClone(snapshot.scorecard)
      : emptyScorecard(ball.cycle, snapshot.scorecard.oversPerInnings);
  applyDelivery(scorecard, ball);
  return {
    ...snapshot,
    scorecard,
    lastSeq: ball.seq,
    recentBalls: [...snapshot.recentBalls.slice(-29), ball],
  };
}

export function useLiveMatch(): LiveMatch {
  const [state, setState] = useState<LiveMatch>({
    snapshot: null,
    balls: [],
    chat: [],
    summary: null,
    connection: 'connecting',
    overs: 0,
    error: null,
  });
  const lastSeq = useRef(0);

  useEffect(() => {
    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout>;
    let silence: ReturnType<typeof setTimeout>;
    let attempts = 0;
    let stopped = false;

    const set = (change: (current: LiveMatch) => Partial<LiveMatch>) =>
      setState((current) => ({ ...current, ...change(current) }));

    /** Full reload of the current state. */
    async function start() {
      try {
        const snapshot = await api<Snapshot>('/api/matches/demo');
        const chat = await api<{ messages: ChatMessage[] }>('/api/matches/demo/chat');
        if (stopped) return;
        lastSeq.current = snapshot.lastSeq;
        set(() => ({ snapshot, balls: [...snapshot.recentBalls].reverse(), chat: chat.messages, error: null }));
        connect();
      } catch (error) {
        if (stopped) return;
        const saved = cached();
        set((current) => ({
          snapshot: current.snapshot ?? saved,
          balls: current.balls.length ? current.balls : [...(saved?.recentBalls ?? [])].reverse(),
          connection: 'offline',
          error: saved ? null : (error as Error).message,
        }));
        schedule(start);
      }
    }

    /** Exponential backoff with jitter, so thousands of phones do not all return at the same instant. */
    function schedule(action: () => void) {
      clearTimeout(retry);
      const delay = Math.min(500 * 2 ** attempts++, 10_000) * (0.5 + Math.random() / 2);
      retry = setTimeout(action, delay);
    }

    function connect() {
      const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
      // `since` asks the server for everything we missed, before it sends live balls.
      const current = new WebSocket(`${protocol}://${location.host}/ws?matchId=demo&since=${lastSeq.current}`);
      socket = current;

      const watch = () => {
        clearTimeout(silence);
        silence = setTimeout(() => current.close(), SILENCE_MS);
      };

      current.onopen = () => {
        attempts = 0;
        watch();
        set(() => ({ connection: 'live' }));
      };
      current.onmessage = (event) => {
        watch();
        receive(JSON.parse(event.data) as ServerMessage);
      };
      current.onclose = () => {
        clearTimeout(silence);
        if (stopped || socket !== current) return;
        set(() => ({ connection: navigator.onLine ? 'reconnecting' : 'offline' }));
        schedule(connect);
      };
    }

    function receive(message: ServerMessage) {
      switch (message.type) {
        case 'ball': {
          if (message.seq <= lastSeq.current) return; // already have it
          if (lastSeq.current > 0 && message.seq > lastSeq.current + 1) {
            // A gap the replay could not fill: start again from a fresh snapshot.
            drop();
            void start();
            return;
          }
          lastSeq.current = message.seq;
          set((s) => ({
            snapshot: s.snapshot && withBall(s.snapshot, message),
            balls: [message, ...s.balls].slice(0, FEED_LENGTH),
          }));
          return;
        }
        case 'commentary':
          set((s) => {
            const add = (b: Ball) => (b.seq === message.ballSeq ? { ...b, commentary: message.text } : b);
            return {
              balls: s.balls.map(add),
              // Also in the snapshot, so the offline copy has the commentary too.
              snapshot: s.snapshot && { ...s.snapshot, recentBalls: s.snapshot.recentBalls.map(add) },
            };
          });
          return;
        case 'chat':
          set((s) => ({ chat: [...s.chat.filter((c) => c.id !== message.id), message].slice(-50) }));
          return;
        case 'summary':
          set(() => ({ summary: message }));
          return;
        case 'over':
          set((s) => ({ overs: s.overs + 1 }));
      }
    }

    function drop() {
      const old = socket;
      socket = null;
      old?.close();
    }

    const reconnectNow = () => {
      if (socket && socket.readyState <= WebSocket.OPEN) return;
      clearTimeout(retry);
      attempts = 0;
      if (lastSeq.current) connect();
      else void start();
    };
    const goOffline = () => {
      set(() => ({ connection: 'offline' }));
      socket?.close();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') reconnectNow();
    };

    window.addEventListener('online', reconnectNow);
    window.addEventListener('offline', goOffline);
    document.addEventListener('visibilitychange', onVisible);
    void start();

    return () => {
      stopped = true;
      clearTimeout(retry);
      clearTimeout(silence);
      drop();
      window.removeEventListener('online', reconnectNow);
      window.removeEventListener('offline', goOffline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // Save the latest scorecard so it can be read with no network.
  useEffect(() => {
    if (state.snapshot) localStorage.setItem(CACHE_KEY, JSON.stringify(state.snapshot));
  }, [state.snapshot]);

  return state;
}
