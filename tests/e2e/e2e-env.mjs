// Addresses shared by the browser-test server (server.mjs) and the test helpers (helpers.ts).

/** A Postgres login that may create databases. scripts/setup-test-db.sh creates the default one. */
export const ADMIN_URL = process.env.TEST_DATABASE_URL ?? 'postgres://kabooom:kabooom@localhost:5432/postgres';

export const E2E_DATABASE = 'kabooom_e2e';

const url = new URL(ADMIN_URL);
url.pathname = `/${E2E_DATABASE}`;
/** The database the browser-test server runs on. It is recreated at the start of every run. */
export const E2E_DATABASE_URL = url.href;

export const BASE_URL = 'http://localhost:4329';

/** Where the browser-test server writes emails instead of sending them. */
export const MAIL_DIR = '.test-mail';
