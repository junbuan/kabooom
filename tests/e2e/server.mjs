// Starts the built site for the browser tests, on a clean database, with emails captured to a folder.
// This is the one place the browser tests' environment is set.
import { rmSync } from 'node:fs';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { ADMIN_URL, BASE_URL, E2E_DATABASE, E2E_DATABASE_URL, MAIL_DIR, PORT } from './e2e-env.mjs';

const admin = new pg.Client({ connectionString: ADMIN_URL });
await admin.connect();
await admin.query(`DROP DATABASE IF EXISTS ${E2E_DATABASE} WITH (FORCE)`);
await admin.query(`CREATE DATABASE ${E2E_DATABASE}`);
await admin.end();

const pool = new pg.Pool({ connectionString: E2E_DATABASE_URL, max: 1 });
await migrate(drizzle(pool), { migrationsFolder: 'drizzle' });
await pool.end();

rmSync(MAIL_DIR, { recursive: true, force: true });

Object.assign(process.env, {
  HOST: 'localhost',
  PORT: String(PORT),
  DATABASE_URL: E2E_DATABASE_URL,
  BETTER_AUTH_URL: BASE_URL,
  BETTER_AUTH_SECRET: 'e2e-only-secret-k9Zr2pQ7wX4eT6uY8',
  MAIL_CAPTURE_DIR: MAIL_DIR,
  // Every receipt photo reads as RM 275.50 at "Test Restaurant", so the receipt form can be tested without Google.
  RECEIPT_FAKE_TOTAL: '275.50',
  // ...and its items, for a bill split by item: they add up to RM 238.50, so RM 37.00 is left for service charge and tax.
  RECEIPT_FAKE_ITEMS: 'Tom yum 38.00;Mala soup base 25.00;Beef slices 62.00;Prawn paste 28.50;Mushrooms 22.00;Rice 15.00;Drinks 48.00',
  // Fixed exchange rates (ringgit per unit) at 4 Dec 2026, so bills in francs and baht can be tested without the real
  // service. Any other currency has no rate, which is how "no rate" is tested.
  RATES_FAKE: 'CHF=4.9046,THB=0.13',
  // The secret the daily reminders job must send (spec §6.4).
  CRON_SECRET: 'test-cron-secret',
  // Where the Contact page says to write.
  CONTACT_EMAIL: 'hello@kabooom.test',
});

await import('../../dist/server/entry.mjs');
