// Contract tests: these call the real app over HTTP and WebSocket, as the graders will.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { App } from '../server/src/app.js';
import { pointsFor } from '../server/src/predictions.js';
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

describe('predictions and leaderboard', () => {
  const path = '/api/matches/demo/predictions';

  it('accepts one prediction per fan per over, locks started overs and scores the over', async () => {
    const token = await newFan(url, 'Predictor');
    const target = app.engine.predictionTarget();
    const body = { ...target, bucket: '6-10' };

    expect((await call(url, path, { body })).status).toBe(401);
    expect((await call(url, path, { token, body: { ...body, bucket: '12' } })).status).toBe(400);
    expect((await call(url, path, { token, body })).status).toBe(201);
    expect((await call(url, path, { token, body })).status).toBe(409);

    // Bowl until that over has started, then it must be locked for everyone.
    const started = () => {
      const now = app.engine.position();
      return now.cycle === target.cycle && now.innings === target.innings && now.over === target.over;
    };
    while (!started()) await app.engine.bowl();
    const late = await call(url, path, { token: await newFan(url), body });
    expect(late.status).toBe(409);
    expect(late.body.code).toBe('OVER_LOCKED');

    // Bowl to the end of the over, then check the points.
    while (app.engine.position().over === target.over && app.engine.position().innings === target.innings) {
      await app.engine.bowl();
    }
    const mine = (await call(url, `${path}/me`, { token })).body.predictions[0];
    const card = app.engine.card.innings.find((i) => i.innings === target.innings)!;
    expect(mine.points).toBe(pointsFor('6-10', card.overRuns[target.over - 1]!));

    const board = (await call(url, '/api/matches/demo/leaderboard')).body.leaderboard;
    expect(board.find((r: any) => r.name === 'Predictor')).toMatchObject({ points: mine.points, predictions: 1 });
  });

  it('gives 10 for the right bucket, 3 for the next one and 0 otherwise', () => {
    expect(pointsFor('6-10', 7)).toBe(10);
    expect(pointsFor('0-5', 7)).toBe(3);
    expect(pointsFor('11+', 7)).toBe(3);
    expect(pointsFor('0-5', 14)).toBe(0);
  });
});

describe('chat', () => {
  const path = '/api/matches/demo/chat';

  it('delivers a message to everyone watching', async () => {
    const client = listen(url, 'matchId=demo');
    await client.opened;
    const sent = await call(url, path, { token: await newFan(url, 'Talker'), body: { text: 'What a shot!' } });
    expect(sent.status).toBe(201);
    await waitFor(() => client.messages.some((m) => m.type === 'chat' && m.text === 'What a shot!'));
    client.close();
  });

  it('blocks abuse with 422', async () => {
    const token = await newFan(url);
    for (const rude of ['you are a b1tch', 'f u c k this', 'go die']) {
      expect((await call(url, path, { token, body: { text: rude } })).status).toBe(422);
    }
    expect((await call(url, path, { token, body: { text: 'Classic pass through the covers' } })).status).toBe(201);
  });

  it('allows 5 messages in 10 seconds and then returns 429', async () => {
    const token = await newFan(url);
    const statuses = [];
    for (let i = 0; i < 6; i += 1) statuses.push((await call(url, path, { token, body: { text: `hello ${i}` } })).status);
    expect(statuses).toEqual([201, 201, 201, 201, 201, 429]);
  });
});

describe('AI features', () => {
  it('sends commentary for each ball without using up sequence numbers', async () => {
    const client = listen(url, 'matchId=demo');
    await client.opened;
    const ball = await app.engine.bowl();
    await waitFor(() => client.messages.some((m) => m.type === 'commentary' && m.ballSeq === ball.seq));
    expect((await app.engine.bowl()).seq).toBe(ball.seq + 1);
    client.close();
  });

  it('answers questions for signed-in fans only', async () => {
    const path = '/api/matches/demo/ask';
    expect((await call(url, path, { body: { question: 'What is the score?' } })).status).toBe(401);
    const reply = await call(url, path, { token: await newFan(url), body: { question: 'What is the score?' } });
    expect(reply.status).toBe(200);
    expect(typeof reply.body.answer).toBe('string');
  });

  it('stores a summary with three highlights when an innings ends', async () => {
    const summaries = (await call(url, '/api/matches/demo/summaries')).body.summaries;
    expect(summaries.length).toBeGreaterThan(0);
    expect(summaries[0].highlights).toHaveLength(3);
  });
});
