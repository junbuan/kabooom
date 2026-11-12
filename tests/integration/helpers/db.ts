import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDb, type Db } from '../../../src/lib/db/client';

/** A Postgres login that may create databases. scripts/setup-test-db.sh creates the default one. */
const ADMIN_URL = process.env.TEST_DATABASE_URL ?? 'postgres://kaboom:kaboom@localhost:5432/postgres';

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
  const name = `kaboom_test_${randomBytes(4).toString('hex')}`;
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
      await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    },
  };
}
