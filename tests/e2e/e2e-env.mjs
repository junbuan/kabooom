// Addresses shared by the browser-test server (server.mjs), Playwright's settings (playwright.config.ts) and the test helpers (helpers.ts).

/**
 * Which part this is when several run side by side (scripts/e2e-parallel.mjs), counting from 1: each part has its own port,
 * database and files, so they never meet. 0 is a run on its own.
 */
export const SLOT = Number(process.env.E2E_SLOT ?? 0);
if (!Number.isInteger(SLOT) || SLOT < 0) throw new Error(`E2E_SLOT must be a whole number, got "${process.env.E2E_SLOT}"`);
const suffix = SLOT === 0 ? '' : `_${SLOT}`;

/** A Postgres login that may create databases. scripts/setup-test-db.sh creates the default one. */
export const ADMIN_URL = process.env.TEST_DATABASE_URL ?? 'postgres://kabooom:kabooom@localhost:5432/postgres';

export const E2E_DATABASE = `kabooom_e2e${suffix}`;

const url = new URL(ADMIN_URL);
url.pathname = `/${E2E_DATABASE}`;
/** The database the browser-test server runs on. It is recreated at the start of every run. */
export const E2E_DATABASE_URL = url.href;

export const PORT = 4329 + SLOT;

export const BASE_URL = `http://localhost:${PORT}`;

/** Where the browser-test server writes emails instead of sending them. */
export const MAIL_DIR = `.test-mail${suffix}`;

/** Where auth.setup.ts saves the signed-in session that most tests start from. */
export const AINA_SESSION = `tests/e2e/.auth/aina${suffix}.json`;

/** Where Playwright keeps what a failed test leaves behind. It empties the folder at the start of a run, so parts can't share one. */
export const RESULTS_DIR = SLOT === 0 ? 'test-results' : `test-results/part${suffix}`;
