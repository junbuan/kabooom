// PROTOTYPE tooling, throwaway. Run after seed.mjs. Adds the states the balance checks need: the busiest event (a date vote,
// updates, a plan, nine people, two bills), an organiser who is alone, and a signed-in friend (Mei).
import { createRequire } from 'node:module';
import { readdir, readFile, writeFile } from 'node:fs/promises';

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

const sql = async (text, params = []) => {
  const c = new pg.Client({ connectionString: DB });
  await c.connect();
  try { return (await c.query(text, params)).rows; } finally { await c.end(); }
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
let n = 0;
const id = (p) => `${p}${Date.now()}${n++}`;

const browser = await chromium.launch();

// ---- Aina's session (saved earlier) ----
const ainaCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState: `${OUT}/aina.json` });
const aina = await ainaCtx.newPage();
const [ainaRow] = await sql(`select id, email, name from "user" where name = 'Aina' order by created_at desc limit 1`);

// An event Aina is alone in (the thinnest organiser page).
await aina.goto(`${BASE}/events/new`);
await aina.getByLabel('Title').fill('Movie night');
await aina.getByLabel('Start date').fill(dateAhead(6));
await aina.getByLabel('Start time').fill('20:30');
await aina.getByLabel('Place').fill('TGV Mid Valley');
await aina.getByRole('button', { name: 'Create event' }).click();
await aina.waitForURL(/\/events\/[A-Za-z0-9]{12}$/);
const thinUrl = aina.url();

// The busiest organiser page: a plan, two updates, a date vote, nine people, two bills.
await aina.goto(`${BASE}/events/new`);
await aina.getByLabel('Title').fill('Langkawi beach weekend');
await aina.getByLabel('Start date').fill(dateAhead(40));
await aina.getByLabel('Start time').fill('09:00');
await aina.getByLabel('Place').fill('Pantai Cenang, Langkawi');
await aina.getByRole('button', { name: 'Create event' }).click();
await aina.waitForURL(/\/events\/[A-Za-z0-9]{12}$/);
const busyUrl = aina.url();
const busyId = busyUrl.split('/').pop();

await sql(`update events set description = $1 where id = $2`, [
  'Fri: drive up to Kuala Perlis, 11:00 ferry.\nSat: island hop, then seafood dinner at Pantai Cenang.\nSun: late brunch, back on the 17:30 ferry.\nPack sunscreen, a dry bag and cash for the boat.', busyId]);
for (const [who, body, ago] of [
  ['Aina', 'Booked the ferry for 11:00 on Friday. Please be at the jetty by 10:30.', '3 hours'],
  ['Aina', 'Rooms are sorted: two families of four, plus a double for Chloe and Dev.', '2 days'],
]) await sql(`insert into event_updates (id, event_id, author_user_id, author_name, body, created_at) values ($1,$2,$3,$4,$5, now() - $6::interval)`, [id('upd'), busyId, ainaRow.id, who, body, ago]);
const [host] = await sql(`select id from participants where event_id = $1 and role = 'host'`, [busyId]);
const people = [['Mei', 'going'], ['Fariq', 'going'], ['Chloe', 'going'], ['Dev', 'going'], ['Eli', 'maybe'], ['Faye', 'maybe'], ['Ben', 'declined'], ['Uncle Tan', 'invited']];
const partIds = [];
for (const [name, answer] of people) {
  const [u] = await sql(`select id, email from "user" where name = $1 order by created_at limit 1`, [name]);
  const pid = id('pp'); partIds.push(pid);
  await sql(`insert into participants (id, event_id, email, user_id, role, answer, send_status, invited_at, answered_at) values ($1,$2,$3,$4,'guest',$5,'sent',clock_timestamp(), case when $5='invited' then null else clock_timestamp() end)`, [pid, busyId, u.email, u.id, answer]);
}
for (const d of [38, 40, 41]) {
  const oid = id('opt');
  await sql(`insert into event_date_options (id, event_id, starts_at, all_day) values ($1,$2, (($3::date) at time zone 'Asia/Kuala_Lumpur'), true)`, [oid, busyId, dateAhead(d)]);
  for (const pid of partIds.slice(0, d === 40 ? 4 : 2)) await sql(`insert into event_date_votes (option_id, participant_id) values ($1,$2) on conflict do nothing`, [oid, pid]);
}
for (const [t, tot] of [['Ferry tickets', '168.00'], ['Seafood dinner', '412.80']]) {
  await aina.goto(busyUrl);
  await aina.getByRole('link', { name: 'Add a bill' }).click();
  await aina.getByLabel('What it was').fill(t);
  await aina.getByLabel('Total').fill(tot);
  await aina.getByRole('button', { name: 'Save bill' }).click();
  await aina.getByRole('heading', { level: 1, name: t }).waitFor();
}

// ---- Mei, signed in: the friend's view ----
const [mei] = await sql(`select email from "user" where name = 'Mei' order by created_at limit 1`);
await sql('delete from rate_limit');
const meiCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const mp = await meiCtx.newPage();
await mp.goto(`${BASE}/signin`);
await mp.getByLabel('Email').fill(mei.email);
await mp.getByRole('button', { name: 'Send code' }).click();
await mp.getByLabel('6-digit code').waitFor();
await mp.getByLabel('6-digit code').fill(await codeFor(mei.email));
await mp.getByRole('button', { name: 'Sign in' }).click();
await mp.waitForURL(u => !u.pathname.startsWith('/signin'));
if (mp.url().includes('/welcome')) { await mp.getByLabel('Display name').fill('Mei'); await mp.getByRole('button', { name: 'Continue' }).click(); await mp.waitForURL(u => !u.pathname.startsWith('/welcome')); }
await meiCtx.storageState({ path: `${OUT}/mei.json` });

const state = JSON.parse(await readFile(`${OUT}/lab-state.json`, 'utf8'));
await writeFile(`${OUT}/lab-state.json`, JSON.stringify({ ...state, thinUrl, busyUrl, mei: mei.email }, null, 2));
console.log(JSON.stringify({ thinUrl, busyUrl, mei: mei.email }));
await browser.close();
