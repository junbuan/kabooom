// PROTOTYPE tooling, throwaway. Serves the click-through site on four ports, one per style, with no app and no database.
//
//   node docs/mockups/2026-12-15-desktop-layout/tools/serve-site.mjs
//
//   http://localhost:4330   today (before)
//   http://localhost:4331   A  Main + side
//   http://localhost:4332   B  Pinned + list
//   http://localhost:4333   C  Even lanes
//
// Every port serves the whole site; the port only chooses where "/" starts. Each page has a small bar (bottom right) to switch
// style and page, and the left and right arrow keys cycle the style. /index.html on any port is the preview shell.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';

const SITE = process.env.LAB_SITE ?? new URL('../site/', import.meta.url).pathname;
const PORTS = { before: 4330, a: 4331, b: 4332, c: 4333 };
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2', '.json': 'application/json' };

for (const [style, port] of Object.entries(PORTS)) {
  http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://localhost:${port}`);
      if (url.pathname === '/') { res.writeHead(302, { location: `/${style}/home.html` }).end(); return; }
      const file = normalize(join(SITE, decodeURIComponent(url.pathname)));
      if (!file.startsWith(SITE.endsWith(sep) ? SITE : SITE + sep)) { res.writeHead(403).end('Not here'); return; }
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
    }
  }).listen(port, 'localhost', () => console.log(`${style.padEnd(7)} http://localhost:${port}`));
}
