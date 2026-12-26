// Contract tests: these call the real app over HTTP and WebSocket, as the graders will.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../server/src/app.js';
import { call, listen, newFan, startTestApp, testConfig, waitFor } from './helpers.js';

let app: App;
let url: string;

beforeAll(async () => {
  ({ app, url } = await startTestApp());
}, 60_000);

afterAll(async () => {
  await app.close();
});

const bowl = async (count: number) => {
  for (let i = 0; i < count; i += 1) await app.engine.bowl();
};

describe('health and auth', () => {
  it('reports health', async () => {
    expect((await call(url, '/api/health')).body).toEqual({ status: 'ok' });
  });

  it('signs up and logs in, always as a fan', async () => {
    const account = { email: 'new@example.test', password: 'secret123', name: 'New', role: 'admin' };
    const signup = await call(url, '/api/auth/signup', { body: account });
    expect(signup.status).toBe(201);
    expect(signup.body.token).toBeTruthy();
    expect(signup.body.user.role).toBe('fan');

    expect((await call(url, '/api/auth/signup', { body: account })).status).toBe(409);
    expect((await call(url, '/api/auth/login', { body: account })).status).toBe(200);
    expect((await call(url, '/api/auth/login', { body: { ...account, password: 'nope' } })).status).toBe(401);
  });

  it('lets only an admin use simulate', async () => {
    const path = '/api/matches/demo/simulate';
    expect((await call(url, path, { method: 'POST' })).status).toBe(401);
    expect((await call(url, path, { method: 'POST', token: await newFan(url) })).status).toBe(403);

    const admin = await call(url, '/api/auth/login', {
      body: { email: testConfig.adminEmail, password: testConfig.adminPassword },
    });
    const bowled = await call(url, path, { method: 'POST', token: admin.body.token });
    expect(bowled.status).toBe(200);
    expect(bowled.body.balls).toHaveLength(1);
  });
});

describe('live feed and realtime', () => {
  it('returns every ball after seq, in order', async () => {
    await bowl(12);
    const all = (await call(url, '/api/matches/demo/balls')).body.balls;
    const seqs: number[] = all.map((b: any) => b.seq);
    expect(seqs).toEqual(seqs.map((_, i) => seqs[0]! + i));

    const later = (await call(url, `/api/matches/demo/balls?since=${seqs[4]}`)).body.balls;
    expect(later.map((b: any) => b.seq)).toEqual(seqs.slice(5));
  });

  it('replays missed balls before live ones when a client reconnects', async () => {
    const before = app.engine.snapshot().lastSeq;
    await bowl(5);
    const client = listen(url, `matchId=demo&since=${before}`);
    await client.opened;
    await bowl(3);
    await waitFor(() => client.balls().length >= 8);

    expect(client.balls().map((b) => b.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => before + n));
    client.close();
  });

  it('sends every ball to 50 clients', async () => {
    const clients = Array.from({ length: 50 }, () => listen(url, 'matchId=demo'));
    await Promise.all(clients.map((c) => c.opened));
    await bowl(3);
    await waitFor(() => clients.every((c) => c.balls().length >= 3));
    for (const client of clients) client.close();
  });

  it('closes the socket for an unknown match', async () => {
    const client = listen(url, 'matchId=nope');
    const code = await new Promise((resolve) => client.socket.once('close', resolve));
    expect(code).toBe(1008);
  });

  it('keeps seq increasing when the match loops', async () => {
    const start = app.engine.snapshot();
    let last = start.lastSeq;
    while (app.engine.card.cycle === start.match.cycle) {
      const ball = await app.engine.bowl();
      expect(ball.seq).toBe(last + 1);
      last = ball.seq;
    }
  }, 60_000);
});
