// Paints the app's pictures from the site's own mark (the ticket in public/favicon.svg): the home-screen icons, the iPhone icon
// and the share card (og.png). Run it again after changing the mark:
//
//   node scripts/make-icons.mjs           draws everything, then checks what it drew
//   node scripts/make-icons.mjs --check   only checks the pictures already there
//
// It needs a Chromium browser, the one the browser tests use. The pictures it writes are committed; nothing runs it at build time.
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const GREEN = '#364224';
const CREAM = '#FDF7EA';

const favicon = readFileSync('public/favicon.svg', 'utf8');
// The ticket is the last thing in the favicon, after its rounded tile. An icon wants the ticket alone on a full square of green, so
// a phone's own corner or circle is the only shape cut from it (never a tile inside a tile).
const ticket = favicon.slice(favicon.indexOf('<g id="ticket"'), favicon.lastIndexOf('</svg>'));

/**
 * `scale` is how big the ticket is drawn. A maskable icon may be cut to a circle, or to a rounded square, by the phone, and only the
 * middle 80% (a circle of radius 40% of the side) is sure to stay, so its ticket is smaller: its corners reach about 201 of 256.
 * iPhones round the corners themselves and fill any see-through part with black, so every icon is solid green.
 */
const icons = [
  { file: 'public/icons/icon-192.png', size: 192, scale: 1 },
  { file: 'public/icons/icon-512.png', size: 512, scale: 1 },
  { file: 'public/icons/icon-maskable-512.png', size: 512, scale: 0.85, safeCircle: true },
  { file: 'public/apple-touch-icon.png', size: 180, scale: 1 },
];

const font = (path) => readFileSync(path).toString('base64');

/** The share card: the same cream page as the site, the mark and wordmark, the three-step line and the pitch. */
function shareCard() {
  const mark = favicon.replace('<svg ', '<svg width="80" height="80" ');
  return `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: "Bree Serif"; src: url(data:font/woff2;base64,${font('node_modules/@fontsource/bree-serif/files/bree-serif-latin-400-normal.woff2')}) format("woff2"); }
@font-face { font-family: "Atkinson"; font-weight: 200 800; src: url(data:font/woff2;base64,${font('node_modules/@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2')}) format("woff2"); }
html, body { margin: 0; width: 1200px; height: 630px; background: ${CREAM}; overflow: hidden; }
.card { position: absolute; inset: 0; padding: 104px 0 0 97px; }
.brand { display: flex; align-items: center; gap: 28px; }
.brand svg { display: block; flex: none; }
.wordmark { font: 400 58px/1 "Bree Serif", Georgia, serif; color: #90623C; }
.steps { margin: 52px 0 0; font: 400 84px/1 "Bree Serif", Georgia, serif; white-space: nowrap; }
.t1 { color: #978B6B; } .t2 { color: #7C7558; } .t3 { color: #605C42; }
.pitch { margin: 40px 0 0; width: 560px; font: 400 31px/1.45 "Atkinson", system-ui, sans-serif; color: #4A4936; }
</style><div class="card">
<div class="brand">${mark}<span class="wordmark">Kaboom</span></div>
<h1 class="steps"><span class="t1">Plan it</span><span class="t2"> · </span><span class="t2">Split it</span><span class="t2"> · </span><span class="t3">Settle it</span></h1>
<p class="pitch">A free app that helps friends plan outings, split the bill to the sen and settle up.</p></div>`;
}

/** What is in a picture, read back in the browser: whether its corners are solid green and, for a maskable icon, whether anything but green lies outside the safe circle. */
async function inspect(page, file, size, safeCircle) {
  const png = readFileSync(file).toString('base64');
  return page.evaluate(async ({ png, size, safeCircle, green }) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
    context.drawImage(bitmap, 0, 0);
    const { data, width, height } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    const wanted = [1, 3, 5].map(at => parseInt(green.slice(at, at + 2), 16));
    const isGreen = (x, y) => wanted.every((channel, i) => Math.abs(data[(y * width + x) * 4 + i] - channel) <= 3) && data[(y * width + x) * 4 + 3] === 255;
    const corners = [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]].every(([x, y]) => isGreen(x, y));
    let strays = 0;
    if (safeCircle) {
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) if (Math.hypot(x + 0.5 - width / 2, y + 0.5 - height / 2) > 0.4 * width && !isGreen(x, y)) strays++;
    }
    return { width, height, corners, strays };
  }, { png, size, safeCircle, green: GREEN });
}

async function check(page) {
  let bad = 0;
  for (const { file, size, safeCircle } of icons) {
    const { width, height, corners, strays } = await inspect(page, file, size, safeCircle);
    const problems = [
      width !== size || height !== size ? `is ${width}×${height}, not ${size}×${size}` : null,
      corners ? null : 'has corners that are not solid green (a tile inside a tile, or a see-through edge)',
      strays > 0 ? `has ${strays} pixels outside the safe circle that are not green` : null,
    ].filter(Boolean);
    console.log(`${problems.length ? 'FAIL' : 'ok  '} ${file}${problems.length ? `: ${problems.join('; ')}` : ''}`);
    bad += problems.length;
  }
  return bad;
}

const browser = await chromium.launch();
try {
  const checking = process.argv.includes('--check');
  if (!checking) {
    mkdirSync('public/icons', { recursive: true });
    for (const { file, size, scale } of icons) {
      const page = await browser.newPage({ viewport: { width: size, height: size } });
      await page.setContent(
        `<style>html,body{margin:0;width:${size}px;height:${size}px;background:${GREEN}}svg{display:block}</style>` +
          `<svg viewBox="0 0 512 512" width="${size}" height="${size}"><rect width="512" height="512" fill="${GREEN}"/>` +
          `<g transform="translate(256 256) scale(${scale}) translate(-256 -256)">${ticket}</g></svg>`,
      );
      await page.screenshot({ path: file });
      await page.close();
      console.log(`${file} (${size}×${size}, ticket at ${scale * 100}%)`);
    }
    const card = await browser.newPage({ viewport: { width: 1200, height: 630 } });
    await card.setContent(shareCard());
    await card.evaluate(() => document.fonts.ready);
    await card.screenshot({ path: 'public/og.png' });
    await card.close();
    console.log('public/og.png (1200×630)');
  }
  const page = await browser.newPage();
  const bad = await check(page);
  if (bad > 0) process.exitCode = 1;
} finally {
  await browser.close();
}
