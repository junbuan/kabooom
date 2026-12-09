import { describe, it, expect } from 'vitest';
import { render } from './helpers';
import ThemeToggle from '../../src/components/ThemeToggle.astro';
import BaseHead from '../../src/components/BaseHead.astro';
import { THEME_COLORS, THEME_KEY, resolveTheme } from '../../src/lib/theme';

describe('ThemeToggle', () => {
  it('is a button that says what it does and what state it is in', async () => {
    const html = await render(ThemeToggle);
    expect(html).toMatch(/<button[^>]+class="[^"]*\btheme-btn\b[^"]*"/);
    expect(html).toMatch(/<button[^>]+type="button"/);
    expect(html).toMatch(/<button[^>]+aria-label="Dark mode"/);
    // Drawn as light; the script brings it in line before the first paint matters.
    expect(html).toMatch(/<button[^>]+aria-pressed="false"/);
  });

  it('draws the sun that turns into the moon, hidden from screen readers, and its name for the hover', async () => {
    const html = await render(ThemeToggle);
    expect(html).toMatch(/<svg[^>]+class="[^"]*\btheme-toggle\b[^"]*"[^>]+aria-hidden="true"/);
    expect(html).toContain('main-circle');
    expect(html).toContain('sun-rays');
    expect(html).toContain('moon-cradle');
    expect(html).toMatch(/<span[^>]+class="[^"]*\blabel\b[^"]*"[^>]+aria-hidden="true"[^>]*>Light mode<\/span>/);
  });
});

describe('the script that picks the theme before the page paints', () => {
  /** Runs the script BaseHead puts in the page, on a page and a device made just for the run. */
  async function prepaint(stored: string | null, prefersDark: boolean) {
    const html = await render(BaseHead, { title: 'Events' });
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].filter(([, , body]) => body.includes('dataset.theme'));
    expect(scripts).toHaveLength(1);
    // It has to be a plain inline script: a bundled one is deferred, and the page would flash the wrong colours first.
    expect(scripts[0][1]).not.toMatch(/type="module"|\bsrc=/);

    const metas = ['#FDF7EA', '#1B1D15'].map(content => ({ content, setAttribute(name: string, value: string) { if (name === 'content') this.content = value; } }));
    const root = { dataset: {} as Record<string, string> };
    const document = { documentElement: root, querySelectorAll: (selector: string) => (selector.includes('theme-color') ? metas : []) };
    const localStorage = { getItem: (key: string) => (key === THEME_KEY ? stored : null) };
    const matchMedia = (query: string) => ({ matches: query.includes('dark') && prefersDark });
    new Function('document', 'localStorage', 'matchMedia', scripts[0][2])(document, localStorage, matchMedia);
    return { theme: root.dataset.theme, bar: metas.map(meta => meta.content) };
  }

  it.each([
    ['dark', false], ['dark', true], ['light', false], ['light', true], [null, false], [null, true], ['banana', true], ['', false],
  ] as const)('picks what resolveTheme picks for a saved %j on a dark device (%s)', async (stored, prefersDark) => {
    const expected = resolveTheme(stored, prefersDark);
    expect(await prepaint(stored, prefersDark)).toEqual({ theme: expected, bar: [THEME_COLORS[expected], THEME_COLORS[expected]] });
  });

  it('still picks when the browser will not let it read what was saved', async () => {
    const html = await render(BaseHead);
    const body = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(match => match[1]).find(text => text.includes('dataset.theme'))!;
    const root = { dataset: {} as Record<string, string> };
    const document = { documentElement: root, querySelectorAll: () => [] };
    const localStorage = { getItem: () => { throw new Error('blocked'); } };
    new Function('document', 'localStorage', 'matchMedia', body)(document, localStorage, () => ({ matches: true }));
    expect(root.dataset.theme).toBe('dark');
  });
});
