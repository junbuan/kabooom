import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDb, type Db } from '../../../src/lib/db/client';

/** A Postgres login that may create databases. scripts/setup-test-db.sh creates the default one. */
const ADMIN_URL = process.env.TEST_DATABASE_URL ?? 'postgres://kabooom:kabooom@localhost:5432/postgres';

export interface TestDb {
  url: string;
  db: Db;
  pool: pg.Pool;
  /** Closes the pool and removes the database. */
  drop(): Promise<void>;
}

async function admin(sql: string): Promise<void> {
  const client = new pg.Client({ connectionString: ADMIN_URL });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

/** Creates a database of its own for one test file, with every migration applied. */
export async function createTestDb(): Promise<TestDb> {
  const name = `kabooom_test_${randomBytes(4).toString('hex')}`;
  await admin(`CREATE DATABASE ${name}`);
  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  const { db, pool } = createDb(url.href);
  await migrate(db, { migrationsFolder: 'drizzle' });
  return {
    url: url.href,
    db,
    pool,
    async drop() {
      await pool.end();
      // Postgres's own workers (autovacuum, say) can be inside a database that has just been filled, and a login that is not a
      // superuser may not end them. They let go in a moment, so the drop is asked again rather than failing a test file for it.
      for (let attempt = 1; ; attempt += 1) {
        try {
          await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
          return;
        } catch (error) {
          if (attempt >= 20 || !/permission denied to terminate process/.test(String((error as Error).message))) throw error;
          await new Promise(resolve => setTimeout(resolve, 250));
        }
      }
    },
  };
}
