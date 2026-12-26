import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { buildApp, type App } from '../server/src/app.js';
import type { Config } from '../server/src/config.js';

export const testConfig: Config = {
  port: 0,
  databaseUrl: null,
  dataDir: 'memory://',
  jwtSecret: 'test-secret',
  adminEmail: 'admin@example.test',
  adminPassword: 'admin-test-password',
  llmBaseUrl: 'http://127.0.0.1:9/v1',
  llmApiKey: null,
  llmModel: null,
  llmPerMinute: 0,
  llmWriterPerDay: 0,
  ballIntervalMs: 2500,
  overs: 20,
  retainCycles: 3,
};

export async function startTestApp(changes: Partial<Config> = {}): Promise<{ app: App; url: string }> {
  const app = await buildApp({ ...testConfig, ...changes });
  await app.server.listen({ port: 0, host: '127.0.0.1' });
  const { port } = app.server.server.address() as AddressInfo;
  return { app, url: `http://127.0.0.1:${port}` };
}

export async function call(url: string, path: string, options: { token?: string; body?: unknown; method?: string } = {}) {
  const response = await fetch(url + path, {
    method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
    headers: {
      ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  return { status: response.status, body: (await response.json()) as any };
}

let users = 0;
export async function newFan(url: string, name = 'Fan'): Promise<string> {
  users += 1;
  const { body } = await call(url, '/api/auth/signup', {
    body: { email: `fan${users}@example.test`, password: 'fan-test-password', name },
  });
  return body.token;
}

/** A WebSocket client that remembers every message it receives. */
export function listen(url: string, query: string) {
  const socket = new WebSocket(`${url.replace('http', 'ws')}/ws?${query}`);
  const messages: any[] = [];
  socket.on('message', (data) => messages.push(JSON.parse(data.toString())));
  const opened = new Promise<void>((resolve, reject) => {
    socket.once('open', () => resolve());
    socket.once('error', reject);
  });
  return {
    socket,
    messages,
    opened,
    balls: () => messages.filter((m) => m.type === 'ball'),
    close: () => socket.close(),
  };
}

export async function waitFor(check: () => boolean, ms = 2000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('timed out waiting');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
