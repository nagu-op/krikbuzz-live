import { mkdirSync } from 'node:fs';
import pg from 'pg';

/**
 * A tiny database interface with two implementations:
 *  - real Postgres when DATABASE_URL is set (production)
 *  - PGlite, Postgres compiled to WebAssembly, for local work and tests (no server to install)
 * Both speak the same SQL.
 */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS balls (
  match_id TEXT NOT NULL,
  seq      INTEGER NOT NULL,
  cycle    INTEGER NOT NULL,
  data     JSONB NOT NULL,
  PRIMARY KEY (match_id, seq)
);

CREATE TABLE IF NOT EXISTS predictions (
  id         SERIAL PRIMARY KEY,
  match_id   TEXT NOT NULL,
  cycle      INTEGER NOT NULL,
  innings    INTEGER NOT NULL,
  over_no    INTEGER NOT NULL,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  bucket     TEXT NOT NULL,
  points     INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (match_id, cycle, innings, over_no, user_id)
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id         SERIAL PRIMARY KEY,
  match_id   TEXT NOT NULL,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  name       TEXT NOT NULL,
  text       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS commentary_cache (
  key  TEXT PRIMARY KEY,
  text TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS summaries (
  match_id TEXT NOT NULL,
  cycle    INTEGER NOT NULL,
  innings  INTEGER NOT NULL,
  data     JSONB NOT NULL,
  PRIMARY KEY (match_id, cycle, innings)
);
`;

export async function openDb(databaseUrl: string | null, dataDir: string): Promise<Db> {
  const db = databaseUrl ? postgres(databaseUrl) : await embedded(dataDir);
  await db.exec(SCHEMA);
  return db;
}

function postgres(connectionString: string): Db {
  const pool = new pg.Pool({ connectionString, max: 10 });
  // Without this handler, a dropped idle connection would crash the process.
  pool.on('error', (error) => console.error('database connection error', error.message));
  return {
    async query<T>(sql: string, params: unknown[] = []) {
      return (await pool.query(sql, params)).rows as T[];
    },
    async exec(sql) {
      await pool.query(sql);
    },
    close: () => pool.end(),
  };
}

async function embedded(dataDir: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  if (!dataDir.startsWith('memory://')) mkdirSync(dataDir, { recursive: true });
  const lite = new PGlite(dataDir);
  return {
    async query<T>(sql: string, params: unknown[] = []) {
      return (await lite.query(sql, params)).rows as T[];
    },
    async exec(sql) {
      await lite.exec(sql);
    },
    close: () => lite.close(),
  };
}
