// Draws the app's icons from the site's own mark (public/favicon.svg) on the cream the page is painted in, so a phone's home
// screen and splash screen match the site. Run it again after changing the mark:
//
//   node scripts/make-icons.mjs
//
// It needs a Chromium browser, the one the browser tests use. The pictures it writes are committed; nothing runs it at build time.
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const CREAM = '#FDF7EA';
const mark = readFileSync('public/favicon.svg', 'utf8');

/**
 * `scale` is how much of the picture the mark fills. A maskable icon may be cut to a circle, or to a rounded square, by the
 * phone, and only its middle 80% is sure to stay, so its mark is smaller.
 */
const icons = [
  { file: 'public/icons/icon-192.png', size: 192, scale: 0.82 },
  { file: 'public/icons/icon-512.png', size: 512, scale: 0.82 },
  { file: 'public/icons/icon-maskable-512.png', size: 512, scale: 0.7 },
  // iPhones round the corners themselves, and fill any see-through part with black: so this one is solid cream.
  { file: 'public/apple-touch-icon.png', size: 180, scale: 0.82 },
];

mkdirSync('public/icons', { recursive: true });
const browser = await chromium.launch();
try {
  for (const { file, size, scale } of icons) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    const side = Math.round(size * scale);
    await page.setContent(
      `<style>html,body{margin:0;width:${size}px;height:${size}px;background:${CREAM};display:grid;place-items:center}svg{width:${side}px;height:${side}px}</style>${mark}`,
    );
    await page.screenshot({ path: file });
    await page.close();
    console.log(`${file} (${size}×${size})`);
  }
} finally {
  await browser.close();
}
