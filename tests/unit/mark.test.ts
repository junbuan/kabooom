import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// The ticket mark is one drawing in four places: the favicon, the logo beside the wordmark, the offline page, and the script
// that paints the home-screen icons and the share card from the favicon. They cannot share a file (the offline page must stand
// alone), so this keeps them the same drawing, in the same colours in light and dark.
const FILES = { favicon: 'public/favicon.svg', logo: 'src/components/Logo.astro', offline: 'public/offline.html' } as const;
const text = Object.fromEntries(Object.entries(FILES).map(([name, path]) => [name, readFileSync(path, 'utf8')])) as Record<keyof typeof FILES, string>;

const TICKET = /d="(M96 150H[^"]+)"/;
const COLOURS = ['#364224', '#FDF7EA', '#CCB496', '#F6A426'];

describe('the ticket mark', () => {
  it.each(Object.keys(FILES) as (keyof typeof FILES)[])('is drawn in %s', name => {
    expect(text[name].match(TICKET)?.[1], `ticket outline in ${name}`).toBeDefined();
  });

  it('is the same outline everywhere', () => {
    const outlines = new Set(Object.values(text).map(file => file.match(TICKET)?.[1]));
    expect(outlines.size).toBe(1);
    expect([...outlines][0]).toBeDefined();
  });

  it.each(Object.keys(FILES) as (keyof typeof FILES)[])('keeps its own colours in %s: green tile, cream ticket, tan tear line, amber dot', name => {
    for (const colour of COLOURS) expect(text[name].toUpperCase(), colour).toContain(colour);
  });

  it('has the K cut into the ticket in each file', () => {
    for (const file of Object.values(text)) expect(file).toContain('M284 190V322');
  });

  it('ends the favicon with the ticket group, which the icon script cuts out by its id', () => {
    const favicon = text.favicon;
    expect(favicon).toContain('<g id="ticket"');
    expect(favicon.slice(favicon.indexOf('<g id="ticket"')).trimEnd().endsWith('</svg>')).toBe(true);
    // Only the favicon needs the id: it is in a page of its own, and the logo may appear twice in one page.
    expect(text.logo).not.toContain('id="ticket"');
    expect(text.offline).not.toContain('id="ticket"');
  });
});
