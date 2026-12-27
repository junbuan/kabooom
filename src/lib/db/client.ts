import { attachDatabasePool } from '@vercel/functions/db-connections';
import pg from 'pg';
import { drizzle, type NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import * as schema from './schema';
import { requireEnv } from '../env';
import { withCheckedSsl } from './url';

/**
 * The database, or a transaction on it. Rules take either, so one rule can call another inside a
 * transaction that holds a lock (src/lib/bills/access.ts).
 */
export type Db = PgDatabase<NodePgQueryResultHKT, typeof schema>;

/**
 * Opens a small connection pool on a database. Nothing connects until the first query. An idle connection is kept for half a minute:
 * long enough to read a page and open the next one, which then doesn't wait for a new connection.
 */
export function createDb(url: string, opts: { max?: number } = {}): { db: Db; pool: pg.Pool } {
  const pool = new pg.Pool({ connectionString: withCheckedSsl(url), max: opts.max ?? 5, connectionTimeoutMillis: 5000, idleTimeoutMillis: 30_000 });
  // Vercel pauses a server between visits, and a paused server can't close its idle connections: they would pile up on the database.
  // This keeps the server awake until they have closed. Anywhere else it does nothing.
  attachDatabasePool(pool);
  // A sleeping database drops its idle connections. pg reports each as an 'error' event on the pool,
  // and Node treats an 'error' event with no listener as fatal. The pool replaces the connection itself.
  pool.on('error', error => console.error('Database connection dropped:', error.message));
  return { db: drizzle(pool, { schema }), pool };
}

let shared: Db | undefined;

/** The app's database, opened on first use from DATABASE_URL. */
export function getDb(): Db {
  shared ??= createDb(requireEnv('DATABASE_URL')).db;
  return shared;
}

const CONNECTION_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', '57P03', '08006', '08001', '08004']);
const CONNECTION_MESSAGE = /Connection terminated|timeout exceeded when trying to connect/i;

/**
 * True when an error means the database could not be reached, as opposed to a query being wrong.
 * Drizzle wraps every database error and keeps the original as `cause`, so the causes are checked too.
 */
export function isConnectionError(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth <= 5 && current && typeof current === 'object'; depth++) {
    const { code, message, cause } = current as { code?: unknown; message?: unknown; cause?: unknown };
    if (typeof code === 'string' && CONNECTION_CODES.has(code)) return true;
    if (typeof message === 'string' && CONNECTION_MESSAGE.test(message)) return true;
    current = cause;
  }
  return false;
}

/**
 * Runs `fn`, and if the database could not be reached, waits and tries again.
 * A free Neon database sleeps when idle; the first request after a quiet spell can arrive before it is awake.
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  opts: { retries?: number; delayMs?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<T> {
  const { retries = 1, delayMs = 500, sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)) } = opts;
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= retries || !isConnectionError(error)) throw error;
      await sleep(delayMs);
    }
  }
}
