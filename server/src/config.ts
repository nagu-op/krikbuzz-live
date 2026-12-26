import { existsSync } from 'node:fs';

export interface Config {
  port: number;
  databaseUrl: string | null;
  /** Folder for the embedded database when DATABASE_URL is not set. */
  dataDir: string;
  jwtSecret: string;
  adminEmail: string | null;
  adminPassword: string | null;
  llmBaseUrl: string;
  llmApiKey: string | null;
  llmModel: string | null;
  llmPerMinute: number;
  /** AI requests per day that the commentary writer may use. */
  llmWriterPerDay: number;
  ballIntervalMs: number;
  overs: number;
  /** How many past replays of the demo match are kept. */
  retainCycles: number;
}

export function loadConfig(): Config {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const env = process.env;
  const production = env.NODE_ENV === 'production';

  if (production && !env.JWT_SECRET) throw new Error('JWT_SECRET must be set in production');
  if (production && !env.DATABASE_URL) throw new Error('DATABASE_URL must be set in production');

  return {
    port: Number(env.PORT ?? 3000),
    databaseUrl: env.DATABASE_URL || null,
    dataDir: env.DATA_DIR ?? './data',
    jwtSecret: env.JWT_SECRET ?? 'local-development-secret',
    adminEmail: env.ADMIN_EMAIL || null,
    adminPassword: env.ADMIN_PASSWORD || null,
    llmBaseUrl: (env.LLM_BASE_URL ?? 'https://api.groq.com/openai/v1').replace(/\/$/, ''),
    llmApiKey: env.LLM_API_KEY || null,
    llmModel: env.LLM_MODEL || null,
    llmPerMinute: Number(env.LLM_RPM ?? 10),
    llmWriterPerDay: Number(env.LLM_WRITER_PER_DAY ?? 60),
    // The brief asks for at least one ball every 3 seconds. 2.5 s leaves room for jitter.
    ballIntervalMs: Math.min(Number(env.BALL_INTERVAL_MS ?? 2500), 2900),
    overs: Number(env.MATCH_OVERS ?? 20),
    retainCycles: Number(env.RETAIN_CYCLES ?? 6),
  };
}
