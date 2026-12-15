// PROTOTYPE tooling, throwaway. Saves the server-rendered HTML of the eight pages the click-through shows.
//
// It reads what seed.mjs and seed-states.mjs left in LAB_OUT (lab-state.json and the two saved sessions) and asks the
// running app for each page, as the organiser (Aina) or as a friend (Mei). It saves the HTML as the server sent it, not
// the page after its own scripts ran, so the layout script can run on it live later.
//
// The app must already be running on :4329 against the seeded database. Do not start it with `node tests/e2e/server.mjs`:
// that drops and recreates the database. Start the built app directly instead, with the same settings:
//   HOST=localhost PORT=4329 DATABASE_URL=postgres://kaboom:kaboom@localhost:5432/kaboom_e2e BETTER_AUTH_URL=http://localhost:4329 \
//   BETTER_AUTH_SECRET=e2e-only-secret-k9Zr2pQ7wX4eT6uY8 MAIL_CAPTURE_DIR=.test-mail node dist/server/entry.mjs
//
// Run: LAB_OUT=./lab-out node docs/mockups/2026-12-15-desktop-layout/tools/snapshot.mjs
import { createRequire } from 'node:module';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const require = createRequire(import.meta.url);
let request;
try { ({ request } = require('playwright')); } catch { ({ request } = require('@playwright/test')); }

const OUT = process.env.LAB_OUT ?? './lab-out';
const BASE = process.env.LAB_BASE ?? 'http://localhost:4329';
const state = JSON.parse(await readFile(`${OUT}/lab-state.json`, 'utf8'));
const path = url => new URL(url, BASE).pathname;

// id -> who is signed in, and the page's path on the server
const PAGES = {
  home: ['aina', '/'],
  events: ['aina', '/events'],
  event: ['aina', path(state.eventUrl)],
  'event-friend': ['mei', path(state.eventUrl)],
  'event-new': ['aina', path(state.thinUrl)],
  'event-busy': ['aina', path(state.busyUrl)],
  bill: ['aina', path(state.billUrl)],
  'bill-friend': ['mei', path(state.billUrl)],
};

await mkdir(`${OUT}/raw`, { recursive: true });
const sessions = {};
for (const [id, [who, p]] of Object.entries(PAGES)) {
  sessions[who] ??= await request.newContext({ baseURL: BASE, storageState: `${OUT}/${who}.json` });
  const res = await sessions[who].get(p, { maxRedirects: 0 });
  if (res.status() !== 200) throw new Error(`${id}: ${p} answered ${res.status()} for ${who} (signed out? seeded?)`);
  const html = await res.text();
  await writeFile(`${OUT}/raw/${id}.html`, html);
  console.log(id.padEnd(13), who.padEnd(5), p.padEnd(44), `${(html.length / 1024).toFixed(0)} KB`);
}
// what the builder needs to turn the server's addresses into the click-through's own pages
await writeFile(`${OUT}/raw/routes.json`, JSON.stringify(PAGES, null, 2));
await Promise.all(Object.values(sessions).map(s => s.dispose()));
