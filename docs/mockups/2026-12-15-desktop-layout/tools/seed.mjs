// PROTOTYPE tooling, throwaway. Seeds a busy corner of the app on the browser-test server and saves a signed-in session.
// Start Postgres (scripts/setup-test-db.sh), build, and run `node tests/e2e/server.mjs` first: it listens on :4329 and
// DROPS AND RECREATES the kaboom_e2e database each time it starts, so seed after starting it, not before.
// Run: LAB_OUT=./lab-out node docs/mockups/2026-12-15-desktop-layout/tools/seed.mjs   (then seed-states.mjs)
import { createRequire } from 'node:module';
import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';

const ROOT = new URL('../../../../', import.meta.url).pathname; // the repo root (docs/mockups/<this folder>/tools)
const projectRequire = createRequire(ROOT + 'package.json');
const pg = projectRequire('pg');
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('@playwright/test')); }

const BASE = 'http://localhost:4329';
const DB = 'postgres://kaboom:kaboom@localhost:5432/kaboom_e2e';
const MAIL = ROOT + '.test-mail';
const OUT = process.env.LAB_OUT ?? './lab-out';
await mkdir(OUT, { recursive: true });

const sql = async (text, params = []) => {
  const c = new pg.Client({ connectionString: DB });
  await c.connect();
  try { return (await c.query(text, params)).rows; } finally { await c.end(); }
};

let serial = 0;
const seedUser = async (name, email = `${name.toLowerCase()}${Date.now()}${serial++}@example.com`) => {
  const id = `seed${Date.now()}${serial++}`;
  await sql(`insert into "user" (id, name, email, email_verified, created_at, updated_at) values ($1,$2,$3,true,now(),now())`, [id, name, email]);
  return { id, email };
};
const addParticipant = async (eventId, user, answer, role = 'guest') => {
  await sql(
    `insert into participants (id, event_id, email, user_id, role, answer, send_status, invited_at, answered_at)
     values ($1,$2,$3,$4,$5,$6,'sent',clock_timestamp(), case when $6 = 'invited' then null else clock_timestamp() end)`,
    [`p${user.id}${serial++}`, eventId, user.email, user.id, role, answer],
  );
};
const codeFor = async (email) => {
  const deadline = Date.now() + 8000;
  for (;;) {
    let names = [];
    try { names = (await readdir(MAIL)).filter(n => n.endsWith('.json')).sort(); } catch {}
    for (const n of names.reverse()) {
      const m = JSON.parse(await readFile(`${MAIL}/${n}`, 'utf8'));
      if (m.to === email.toLowerCase()) { const code = m.subject.match(/^(\d{6}) /)?.[1]; if (code) return code; }
    }
    if (Date.now() > deadline) throw new Error('no code for ' + email);
    await new Promise(r => setTimeout(r, 150));
  }
};
const dateAhead = (d) => new Date(Date.now() + (8 + d * 24) * 3600e3).toISOString().slice(0, 10);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.on('pageerror', e => console.log('pageerror', e.message));

// --- sign in as the organiser ---
const aina = `aina${Date.now()}@example.com`;
await sql('delete from rate_limit');
await page.goto(`${BASE}/signin`);
await page.getByLabel('Email').fill(aina);
await page.getByRole('button', { name: 'Send code' }).click();
await page.getByLabel('6-digit code').waitFor();
await page.getByLabel('6-digit code').fill(await codeFor(aina));
await page.getByRole('button', { name: 'Sign in' }).click();
await page.waitForURL(u => !u.pathname.startsWith('/signin'));
await page.getByLabel('Display name').fill('Aina');
await page.getByRole('button', { name: 'Continue' }).click();
await page.waitForURL(u => !u.pathname.startsWith('/welcome'));

// --- an event Aina organises ---
const newEvent = async (title, days, time, place) => {
  await page.goto(`${BASE}/events/new`);
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Start date').fill(dateAhead(days));
  await page.getByLabel('Start time').fill(time);
  await page.getByLabel('Place').fill(place);
  await page.getByRole('button', { name: 'Create event' }).click();
  await page.waitForURL(/\/events\/[A-Za-z0-9]{12}$/);
  return page.url();
};
const eventUrl = await newEvent('Steamboat Night', 9, '19:00', 'Haidilao SS15');
const eventId = eventUrl.split('/').pop();
await newEvent('Hari Raya open house', 21, '12:30', "Aina's place, Bangsar");
await newEvent('Sunday badminton', 3, '09:00', 'Arena Sports, Subang');

// --- people on Steamboat Night ---
const people = [
  ['Mei', 'going'], ['Fariq', 'going'], ['Chloe', 'going'], ['Dev', 'going'],
  ['Eli', 'maybe'], ['Faye', 'maybe'], ['Ben', 'declined'], ['Uncle Tan', 'invited'], ['Wei Jie', 'invited'],
];
const seeded = {};
for (const [name, answer] of people) { const u = await seedUser(name); seeded[name] = u; await addParticipant(eventId, u, answer); }

// --- an event somebody else organises, with Aina invited and one she answered ---
const mei = seeded['Mei'];
const hostedEvent = async (id, title, days, hour, place, ainaAnswer) => {
  await sql(`insert into events (id, host_id, title, location, starts_at, all_day) values ($1,$2,$3,$4, (($5::date + $6::time) at time zone 'Asia/Kuala_Lumpur'), false)`, [id, mei.id, title, place, dateAhead(days), hour]);
  await addParticipant(id, mei, 'going', 'host');
  const [aUser] = await sql(`select id, email from "user" where email = $1`, [aina]);
  await addParticipant(id, aUser, ainaAnswer);
};
await hostedEvent('seedhost0001', 'Cameron highlands weekend', 30, '08:00', 'Brinchang', 'invited');
await hostedEvent('seedhost0002', 'Mei’s birthday dinner', 14, '19:30', 'Nobu KL', 'going');

// --- bills on Steamboat Night ---
const addBill = async (title, total) => {
  await page.goto(eventUrl);
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await page.getByLabel('What it was').fill(title);
  await page.getByLabel('Total').fill(total);
  await page.getByRole('button', { name: 'Save bill' }).click();
  await page.getByRole('heading', { level: 1, name: title }).waitFor();
  return page.url();
};
const billUrl = await addBill('Haidilao SS15', '275.50');
await page.getByText('Split by item', { exact: true }).click();
await page.getByLabel('Items, one to a line').fill('Tom yum soup base 38.00\nMala soup base 25.00\nBeef slices 62.00\nPrawn paste 28.50\nMushroom platter 22.00\nRice 15.00\nDrinks 48.00');
await page.getByRole('button', { name: 'Add items' }).click();
await page.waitForLoadState('networkidle');
await addBill('Parking at Plaza Mont Kiara', '12.00');
await addBill('Boba run', '36.00');

// --- screenshots ---
const shoot = async (name, url, opts = {}) => {
  await page.goto(url);
  await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running'), undefined, { timeout: 6000 }).catch(() => {});
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: opts.full ?? true });
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  console.log(name, 'page height', h);
};
for (const [w, h] of [[1440, 900]]) {
  await page.setViewportSize({ width: w, height: h });
  await shoot(`home-${w}`, `${BASE}/`);
  await shoot(`events-${w}`, `${BASE}/events`);
  await shoot(`event-${w}`, eventUrl);
  await shoot(`bill-${w}`, billUrl);
  await shoot(`activity-${w}`, `${BASE}/activity`);
  await shoot(`account-${w}`, `${BASE}/account`);
}
await ctx.storageState({ path: `${OUT}/aina.json` });
await writeFile(`${OUT}/lab-state.json`, JSON.stringify({ eventUrl, billUrl, aina }, null, 2));
console.log(JSON.stringify({ eventUrl, billUrl, aina }));
await browser.close();
