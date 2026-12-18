import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { HELP } from '../../src/lib/docs/help';
import { PRIVACY_EN } from '../../src/lib/docs/privacy-en';
import { PRIVACY_MS } from '../../src/lib/docs/privacy-ms';
import { TERMS } from '../../src/lib/docs/terms';
import { inline, linesOf, linksOf, type Doc } from '../../src/lib/docs/types';

/** The pages that are words (privacy in two languages, terms, help): their markup, their links, and that the two privacy notices say the same. */

const DOCS: [string, Doc][] = [['privacy', PRIVACY_EN], ['notis privasi', PRIVACY_MS], ['terms', TERMS], ['help', HELP]];

describe('inline', () => {
  it('splits a line into plain words, bold ones and links', () => {
    expect(inline('See the [privacy notice](/privacy#receipts), and **only** that.')).toEqual([
      { text: 'See the ' }, { link: 'privacy notice', href: '/privacy#receipts' }, { text: ', and ' }, { strong: 'only' }, { text: ' that.' },
    ]);
    expect(inline('[Google](https://ai.google.dev/gemini-api/terms)')).toEqual([{ link: 'Google', href: 'https://ai.google.dev/gemini-api/terms' }]);
  });
  it('reads nothing else as markup', () => {
    expect(inline('a <b>bold</b> [x](javascript:alert(1)) *star*')).toEqual([{ text: 'a <b>bold</b> [x](javascript:alert(1)) *star*' }]);
    expect(inline('plain')).toEqual([{ text: 'plain' }]);
  });
});

describe.each(DOCS)('%s', (_, doc) => {
  it('has a title, a date, an opening and parts with unique ids and headings', () => {
    expect(doc.title.length).toBeGreaterThan(0);
    expect(doc.updated).toMatch(/^\d{1,2} \w+ 20\d\d$/);
    expect(doc.intro.length).toBeGreaterThan(0);
    const ids = doc.sections.map(section => section.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const section of doc.sections) {
      expect(section.id).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
      expect(section.heading.trim()).not.toBe('');
      expect(section.blocks.length).toBeGreaterThan(0);
    }
  });

  it('links only to pages and parts that exist', () => {
    const own = new Set(doc.sections.map(section => section.id));
    for (const href of linksOf(doc).filter(href => href.startsWith('/') || href.startsWith('#'))) {
      const [path, part] = href.split('#');
      if (path === '') {
        // A part of this very page.
        expect(own.has(part), href).toBe(true);
        continue;
      }
      const file = path === '/' ? 'src/pages/index.astro' : `src/pages${path}.astro`;
      expect(existsSync(file), `${href} -> ${file}`).toBe(true);
    }
  });

  it('never ends a line with a stray space or leaves a half-open link', () => {
    for (const block of [...doc.intro, ...doc.sections.flatMap(section => section.blocks)]) {
      for (const line of linesOf(block)) {
        expect(line, line).toBe(line.trim());
        expect(line.match(/\[/g)?.length ?? 0, line).toBe(line.match(/\]\(/g)?.length ?? 0);
        expect((line.match(/\*\*/g)?.length ?? 0) % 2, line).toBe(0);
      }
    }
  });
});

describe('the privacy notice', () => {
  // What Malaysia's PDPA (section 7) says a notice must tell: what is processed, why, where it came from, the right to see and correct it
  // and how to ask, who it is shared with, the choices, and whether giving it is a must. And more: Gemini, going abroad, keeping and deleting.
  const REQUIRED = ['who', 'what', 'purposes', 'sources', 'who-sees', 'sharing', 'receipts', 'abroad', 'keeping', 'rights', 'choices', 'voluntary', 'security', 'children', 'changes'];

  it('has every part, in English and in Bahasa Malaysia, in the same order', () => {
    expect(PRIVACY_EN.sections.map(section => section.id)).toEqual(REQUIRED);
    expect(PRIVACY_MS.sections.map(section => section.id)).toEqual(REQUIRED);
  });

  it('says the same things in both: the same kinds of blocks, in the same numbers, linking to the same places', () => {
    const shape = (doc: Doc) => doc.sections.map(section => section.blocks.map(block => Object.keys(block)[0] + ('p' in block || 'note' in block ? '' : `:${linesOf(block).length}`)));
    expect(shape(PRIVACY_MS)).toEqual(shape(PRIVACY_EN));
    const places = (doc: Doc) => linksOf(doc).sort();
    expect(places(PRIVACY_MS)).toEqual(places(PRIVACY_EN));
  });

  it('says plainly what happens to receipt photos', () => {
    const receipts = (doc: Doc) => doc.sections.find(section => section.id === 'receipts')!.blocks.flatMap(linesOf).join(' ');
    expect(receipts(PRIVACY_EN)).toMatch(/Google/);
    expect(receipts(PRIVACY_EN)).toMatch(/improve its products/);
    expect(receipts(PRIVACY_EN)).toMatch(/do not photograph anything private/i);
    expect(receipts(PRIVACY_MS)).toMatch(/menambah baik produknya/);
    expect(receipts(PRIVACY_MS)).toMatch(/jangan ambil gambar apa-apa yang peribadi/i);
  });

  it('tells people where to ask, in both languages', () => {
    for (const doc of [PRIVACY_EN, PRIVACY_MS]) {
      expect(linksOf(doc)).toContain('/contact');
      expect(linksOf(doc)).toContain('/account/edit');
      expect(linksOf(doc)).toContain('https://www.pdp.gov.my');
    }
  });
});

describe('help and terms', () => {
  it('has every part the help page lists at the top', () => {
    const listed = HELP.intro.flatMap(linesOf).flatMap(line => inline(line)).flatMap(piece => ('href' in piece && piece.href.startsWith('#') ? [piece.href.slice(1)] : []));
    expect(listed.length).toBeGreaterThan(5);
    expect(new Set(HELP.sections.map(section => section.id))).toEqual(new Set(listed));
  });
  it("tells people not to type the service charge and tax into their meal", () => {
    const splitting = HELP.sections.find(section => section.id === 'splitting')!.blocks.flatMap(linesOf).join(' ');
    expect(splitting).toContain('without the service charge and tax');
  });
  it('says Kabooom never handles money', () => expect(TERMS.sections.flatMap(section => section.blocks).flatMap(linesOf).join(' ')).toContain('never touches money'));
});
