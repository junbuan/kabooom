import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ICON_BODIES } from '../../src/lib/icons';

/**
 * An icon drawn in CSS (a mask, where there is no element to hold an <svg>) is the registry's drawing, not a second copy that can
 * drift from it: each `data:image/svg+xml` URL in the stylesheets must decode to the inside of an ICON_BODIES entry, wrapped in the
 * same 24×24, 1.8-stroke, round-capped <svg> that Icon.astro draws.
 */

const STYLES = 'src/styles';
const sheets = readdirSync(STYLES).filter(file => file.endsWith('.css')).map(file => ({ file, css: readFileSync(join(STYLES, file), 'utf8') }));

/** Each data URL as a stylesheet writes it: inside url("…"), with the drawing's own quotes written as ' and < > # as %3C %3E %23. */
const urls = sheets.flatMap(({ file, css }) => [...css.matchAll(/url\("(data:image\/svg\+xml,[^"]*)"\)/g)].map(match => ({ file, url: match[1] })));

/** The drawing the URL carries, with its quotes written as " the way the registry writes them. */
const drawing = (url: string) => decodeURIComponent(url.slice(url.indexOf(',') + 1)).replaceAll("'", '"');
const rootOf = (svg: string) => svg.match(/^<svg[^>]*>/)?.[0] ?? '';
const insideOf = (svg: string) => svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');

describe('icons drawn in CSS', () => {
  it('exist: the arrow at the end of a row is one', () => {
    expect(urls.length).toBeGreaterThan(0);
  });

  it('are all written as url("…"), so none is left unread by these checks', () => {
    const written = sheets.reduce((count, { css }) => count + css.split('data:image/svg+xml').length - 1, 0);
    expect(urls).toHaveLength(written);
  });

  it.each(urls)('$file: its drawing is an icon from the registry', ({ url }) => {
    expect(Object.values(ICON_BODIES)).toContain(insideOf(drawing(url)));
  });

  // Without xmlns the browser will not draw an SVG given as an image: the icon would just be missing.
  it.each(urls)('$file: it is wrapped in the shared svg format', ({ url }) => {
    const root = rootOf(drawing(url));
    for (const part of ['xmlns="http://www.w3.org/2000/svg"', 'viewBox="0 0 24 24"', 'fill="none"', 'stroke-width="1.8"', 'stroke-linecap="round"', 'stroke-linejoin="round"'])
      expect(root).toContain(part);
  });
});
