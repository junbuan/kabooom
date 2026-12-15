// PROTOTYPE tooling, throwaway. Run after seed.mjs and seed-states.mjs (it reads their lab-state.json and sessions from LAB_OUT).
// Usage: LAB_OUT=./lab-out node shoot-lab.mjs --v A,B,C --pages event,bill --w 1440 --scale 1 [--out DIR] [--viewport] [--scroll 700] [--before]
// Injects layout-lab.css/js into the real pages (served on :4329) and screenshots them. Prints column heights.
import { createRequire } from 'node:module';
import { readFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('@playwright/test')); }
const here = dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : (process.argv[i + 1]?.startsWith('--') || process.argv[i + 1] === undefined ? true : process.argv[i + 1]); };
const systems = String(arg('v', 'A,B,C')).split(',');
const pages = String(arg('pages', 'event,bill')).split(',');
const widths = String(arg('w', '1440')).split(',').map(Number);
const scale = Number(arg('scale', 1));
const LAB_OUT = process.env.LAB_OUT ?? './lab-out';
const out = String(arg('out', `${LAB_OUT}/shots`));
const viewportOnly = arg('viewport', false) === true;
const scroll = Number(arg('scroll', 0));
const auth = LAB_OUT;
const state = JSON.parse(await readFile(`${auth}/lab-state.json`, 'utf8'));
const BASE = 'http://localhost:4329';
const EV = state.eventUrl;

const PAGES = {
  home: { who: 'aina', url: `${BASE}/` },
  events: { who: 'aina', url: `${BASE}/events` },
  event: { who: 'aina', url: EV },
  bill: { who: 'aina', url: state.billUrl },
  alone: { who: 'aina', url: state.thinUrl },
  busiest: { who: 'aina', url: state.busyUrl },
  friend: { who: 'mei', url: EV },
  friendbill: { who: 'mei', url: state.billUrl },
};

const css = await readFile(`${here}/../layout-lab.css`, 'utf8');
const js = await readFile(`${here}/../layout-lab.js`, 'utf8');
await mkdir(out, { recursive: true });
const browser = await chromium.launch();

for (const w of widths) {
  const h = w >= 1900 ? 1080 : w >= 1400 ? 900 : 800;
  for (const name of pages) {
    const p = PAGES[name];
    for (const V of ['none', ...systems]) {
      if (V === 'none' && systems.length && !arg('before', false)) continue;
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: scale, storageState: `${auth}/${p.who}.json` });
      const page = await ctx.newPage();
      page.on('pageerror', e => console.log('  pageerror', e.message));
      await page.goto(p.url);
      await page.waitForLoadState('networkidle').catch(() => {});
      if (V !== 'none') {
        await page.evaluate(v => { document.documentElement.dataset.lab = v; }, V);
        await page.addStyleTag({ content: css });
        await page.addScriptTag({ content: js });
      }
      await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running'), undefined, { timeout: 6000 }).catch(() => {});
      if (scroll) { await page.evaluate(y => window.scrollTo(0, y), scroll); await page.waitForTimeout(250); }
      const m = await page.evaluate(() => {
        const hts = sel => [...document.querySelectorAll(sel)].map(e => Math.round(e.getBoundingClientRect().height));
        const page = document.querySelector('.page-body');
        return {
          done: document.documentElement.dataset.labDone,
          state: document.querySelector('[data-lab-state]')?.dataset.labState,
          cuts: document.querySelector('[data-lab-cuts]')?.dataset.labCuts, // the estimates the script cut by (measured in today's single column)
          // what each column really takes up once laid out: first child's top to last child's bottom
          natural: [...document.querySelectorAll('.lab-cols')].flatMap(row => [...row.children].filter(c => c.matches('.lab-col, .lab-pin, .lab-scroll')).map(c => { const k = [...c.children]; return k.length ? Math.round(k.at(-1).getBoundingClientRect().bottom - k[0].getBoundingClientRect().top) : 0; })),
          pageH: document.documentElement.scrollHeight,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          cols: hts('.lab-cols > .lab-col, .lab-cols > .lab-pair, .lab-cols > .lab-pin, .lab-cols > .lab-scroll'),
          laneHts: hts('.lab-col'),
          bodyW: Math.round(page?.getBoundingClientRect().width ?? 0),
        };
      });
      const file = `${out}/${name}-${V}-${w}${scroll ? `-s${scroll}` : ''}.png`;
      await page.screenshot({ path: file, fullPage: !viewportOnly });
      console.log(`${name.padEnd(10)} ${V.padEnd(4)} ${String(w).padStart(4)}  ${JSON.stringify(m)}`);
      await ctx.close();
    }
  }
}
await browser.close();
