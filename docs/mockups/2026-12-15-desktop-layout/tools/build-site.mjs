// PROTOTYPE tooling, throwaway. Builds the click-through site from the snapshots snapshot.mjs saved.
//
// For each of the eight pages it writes four copies, one per style (before, a, b, c), into docs/mockups/<this folder>/site.
// Each is the HTML the server sent, made to work with no server behind it:
//   - the app's two stylesheets become one file, and its hashed font files are copied beside it (Bree Serif and Atkinson,
//     so the look being judged is the real one);
//   - the app's own scripts and its install, icon and share-card links are left out (a client router would try to fetch
//     pages from a server that is not there, and a service worker is refused where this is hosted);
//   - every link to a page that exists here points at its sibling copy; every other link says it is not part of the preview;
//   - the layout script runs live in the page (a, b, c), so it lays the page out for the window it is really in.
//
// Run after snapshot.mjs:  LAB_OUT=./lab-out node docs/mockups/2026-12-15-desktop-layout/tools/build-site.mjs
import { readFile, writeFile, mkdir, copyFile, rm } from 'node:fs/promises';

const LAB = new URL('../', import.meta.url).pathname; // docs/mockups/<this folder>/
const ROOT = new URL('../../../../', import.meta.url).pathname; // the repo root
const OUT = process.env.LAB_OUT ?? './lab-out';
const SITE = process.env.LAB_SITE ?? `${LAB}site`;
const STYLES = ['before', 'a', 'b', 'c'];
const SEARCH = "A page from a clickable preview of a group-outing and bill-splitting web app, shown in one of three desktop layouts or as today's single column. Warm cream pages, olive-green buttons and a left navigation rail. Also known as a design prototype.";

const state = JSON.parse(await readFile(`${OUT}/lab-state.json`, 'utf8'));
const routes = JSON.parse(await readFile(`${OUT}/raw/routes.json`, 'utf8'));
const seg = (url, i) => new URL(url, 'http://x').pathname.split('/')[i];
const ID = { event: seg(state.eventUrl, 2), thin: seg(state.thinUrl, 2), busy: seg(state.busyUrl, 2), bill: seg(state.billUrl, 4) };

const raw = {};
for (const id of Object.keys(routes)) raw[id] = await readFile(`${OUT}/raw/${id}.html`, 'utf8');

// ---- one stylesheet, and the fonts it needs ----
const sheets = [];
for (const html of Object.values(raw)) for (const m of html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)) if (!sheets.includes(m[1])) sheets.push(m[1]);
let css = '';
for (const href of sheets) css += (await readFile(`${ROOT}dist/client${href}`, 'utf8')) + '\n';
const fonts = new Set();
css = css
  .replace(/,url\(\/_astro\/[^)]+\.woff\)format\("woff"\)/g, '') // woff2 is enough for every browser that can run this
  .replace(/url\(\/_astro\/([^)]+\.woff2)\)/g, (_, file) => { fonts.add(file); return `url(fonts/${file})`; });

await rm(SITE, { recursive: true, force: true });
await mkdir(`${SITE}/assets/fonts`, { recursive: true });
await writeFile(`${SITE}/assets/app.css`, css);
for (const f of fonts) await copyFile(`${ROOT}dist/client/_astro/${f}`, `${SITE}/assets/fonts/${f}`);
await copyFile(`${LAB}layout-lab.css`, `${SITE}/assets/lab.css`);
await copyFile(`${LAB}layout-lab.js`, `${SITE}/assets/lab.js`);
await copyFile(`${LAB}tools/lab-page.js`, `${SITE}/assets/lab-page.js`);
await copyFile(`${LAB}tools/site-shell.html`, `${SITE}/index.html`);

// ---- links ----
// The server's address for a page -> this site's copy of it ('friend' pages stay on friend pages).
const mapHref = (href, friend) => {
  let u;
  try { u = new URL(href, 'http://x'); } catch { return null; }
  const p = u.pathname.replace(/\/$/, '') || '/';
  if (p === '/') return 'home.html';
  if (p === '/events') return 'events.html';
  let m = p.match(/^\/events\/([A-Za-z0-9]+)$/);
  if (m) {
    if (m[1] === ID.event) return friend ? 'event-friend.html' : 'event.html';
    if (m[1] === ID.thin) return 'event-new.html';
    if (m[1] === ID.busy) return 'event-busy.html';
    return null;
  }
  m = p.match(/^\/events\/([A-Za-z0-9]+)\/bills\/([A-Za-z0-9]+)$/);
  if (m && m[1] === ID.event && m[2] === ID.bill) return friend ? 'bill-friend.html' : 'bill.html';
  return null;
};
const rewriteAnchors = (html, friend) => html.replace(/<a\b([^>]*)>/g, (tag, attrs) => {
  const h = attrs.match(/\shref="([^"]*)"/);
  if (!h) return tag;
  const href = h[1].replace(/&amp;/g, '&');
  if (href.startsWith('#')) return tag;
  const set = value => `<a${attrs.replace(/\shref="[^"]*"/, ` href="${value}"`)}>`;
  // A real outside link (maps, WhatsApp, calendar) opens outside the preview.
  if (/^https?:\/\//.test(href) && !/^https?:\/\/localhost(:\d+)?(\/|$)/.test(href)) return /\starget=/.test(attrs) ? tag : tag.replace(/>$/, ' target="_blank" rel="noopener noreferrer">');
  const target = mapHref(href, friend);
  return target ? set(target) : set('#').replace(/>$/, ' data-off="1">');
});

// ---- the pages ----
const transform = (html, id, style) => {
  const friend = id.endsWith('-friend');
  const lab = style !== 'before';
  let out = html.replace('<html lang="en">', `<html lang="en" data-lab-style="${style}" data-lab-page="${id}"${lab ? ` data-lab="${style.toUpperCase()}"` : ''}>`);
  out = out
    .replace(/<link rel="(?:preload|icon|manifest|apple-touch-icon)"[^>]*>/g, '')
    .replace(/<meta name="astro-view-transitions-[^"]*"[^>]*>/g, '')
    .replace(/<meta property="og:image[^>]*>/g, '')
    .replace(/<script type="module"[^>]*><\/script>/g, '');
  let first = true;
  out = out.replace(/<link rel="stylesheet" href="[^"]*"[^>]*>/g, () => {
    if (!first) return '';
    first = false;
    return '<link rel="stylesheet" href="../assets/app.css">'
      + (lab ? '<link rel="stylesheet" href="../assets/lab.css"><script src="../assets/lab.js" defer></script>' : '')
      + '<script src="../assets/lab-page.js" defer></script>';
  });
  out = out.replace(/(<title>[^<]*<\/title>)/, `$1<meta name="claude:search" content="${SEARCH}">`);
  return rewriteAnchors(out, friend);
};

let files = 0;
let bytes = 0;
for (const style of STYLES) {
  await mkdir(`${SITE}/${style}`, { recursive: true });
  for (const id of Object.keys(routes)) {
    const page = transform(raw[id], id, style);
    // Only something the browser would fetch matters; the invite link's text may still say localhost.
    for (const bad of ['/_astro/', 'type="module"', 'href="http://localhost:4329', 'src="http://localhost:4329']) if (page.includes(bad)) console.warn(`warning: ${style}/${id}.html still has ${bad}`);
    await writeFile(`${SITE}/${style}/${id}.html`, page);
    files += 1;
    bytes += page.length;
  }
}
console.log(`${files} pages (${(bytes / 1024).toFixed(0)} KB), 1 stylesheet (${(css.length / 1024).toFixed(0)} KB), ${fonts.size} fonts, written to ${SITE}`);
