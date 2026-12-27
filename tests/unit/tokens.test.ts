import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { contrastRatio } from '../../src/lib/color';
import { THEME_COLORS } from '../../src/lib/theme';

const css = readFileSync('src/styles/tokens.css', 'utf8');
const token = (name: string) => css.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();

const palette: Record<string, string> = {
  '--bg': '#FDF7EA', '--tile': '#F5EBDC', '--tile-hover': '#EFE2CF', '--panel': '#FCE4C6',
  '--strong': '#364224', '--on-strong': '#FDF7EA', '--ink': '#3C3C2A', '--body-text': '#4A4936',
  '--muted': '#68665A', '--brand': '#90623C', '--link': '#7E5230', '--olive': '#605C42',
  '--khaki': '#8C8466', '--tan': '#AEA284', '--accent': '#F6A426', '--focus': '#1D6FE0',
  '--danger': '#A63A2B', '--success': '#47682F',
  // The four inks (stamp red, tick green, highlighter amber, pen blue) and a quiet wash of each: ink on paper.
  '--warn': '#7F4E00', '--info': '#1F5C8A',
  '--danger-tint': '#F8DDD6', '--success-tint': '#DFEBD3', '--warn-tint': '#FBE9BF', '--info-tint': '#DBEAF5',
  '--surface': '#FFFDF8',
  '--tagline-1': '#978B6B', '--tagline-2': '#7C7558', '--tagline-3': '#605C42',
  '--on-accent': '#3C3C2A', '--lit': '#FBE0B3',
  '--friend-1': '#CCB496', '--on-friend-1': '#3C3C2A', '--friend-2': '#90623C', '--on-friend-2': '#FDF7EA',
  '--friend-3': '#364224', '--on-friend-3': '#FDF7EA',
};

describe('design tokens', () => {
  it.each(Object.entries(palette))('%s is %s', (name, value) => expect(token(name)?.toUpperCase()).toBe(value.toUpperCase()));

  it.each([
    ['--ink', '--bg', 4.5], ['--body-text', '--bg', 4.5], ['--muted', '--tile', 4.5], ['--link', '--tile', 4.5],
    ['--on-strong', '--strong', 4.5], ['--danger', '--bg', 4.5], ['--success', '--bg', 4.5],
    ['--tagline-1', '--bg', 3], ['--tagline-2', '--bg', 3], ['--tagline-3', '--bg', 3],
    // Writing on the amber highlight, and the initial in each friend's disc.
    ['--on-accent', '--accent', 4.5],
    ['--on-friend-1', '--friend-1', 4.5], ['--on-friend-2', '--friend-2', 4.5], ['--on-friend-3', '--friend-3', 4.5],
  ])('%s on %s reaches %d:1', (fg, bg, min) => expect(contrastRatio(palette[fg], palette[bg])).toBeGreaterThanOrEqual(min));
});

// Dark (review #18): the same names, turned over. They are read from the block for a page set to dark, which follows the light one.
// The same colours are written a second time for a visitor whose browser runs no script: the device decides, as it always did.
const DARK_BLOCK = ':root[data-theme="dark"]';
const DEVICE_BLOCK = '@media screen and (prefers-color-scheme: dark)';
const dark = css.slice(css.indexOf(DARK_BLOCK));
const darkToken = (name: string) => dark.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();

const darkPalette: Record<string, string> = {
  '--bg': '#1B1D15', '--tile': '#25281D', '--tile-hover': '#2E3224', '--panel': '#3B3523', '--surface': '#2A2D21',
  '--strong': '#E9DDBF', '--on-strong': '#1B1D15', '--ink': '#F3ECDA', '--body-text': '#E0D9C4', '--muted': '#B1AA93',
  '--brand': '#E0A878', '--link': '#E6B98A', '--olive': '#A8A47F', '--khaki': '#8C8466', '--tan': '#AEA284', '--accent': '#F6A426',
  '--focus': '#7DB3FF', '--danger': '#F29988', '--success': '#A7CC86',
  '--warn': '#F2C66D', '--info': '#9CC7EE',
  '--danger-tint': '#43292A', '--success-tint': '#2E3B27', '--warn-tint': '#413720', '--info-tint': '#25374C',
  '--tagline-1': '#CDBF98', '--tagline-2': '#B8AE8B', '--tagline-3': '#A39E7C', '--rail-icon': '#A7A07F',
  '--on-accent': '#1B1D15', '--lit': '#473818',
  '--friend-1': '#E8D8BC', '--on-friend-1': '#1B1D15', '--friend-2': '#CE915A', '--on-friend-2': '#1B1D15',
  '--friend-3': '#8F9A6E', '--on-friend-3': '#1B1D15',
};

describe('dark design tokens', () => {
  it.each(Object.entries(darkPalette))('%s is %s', (name, value) => expect(darkToken(name)?.toUpperCase()).toBe(value.toUpperCase()));

  // Text needs 4.5:1; the things you look for but don't read (the focus ring, the nav icons, the button against the page) 3:1.
  it.each([
    ['--ink', '--bg'], ['--ink', '--tile'], ['--ink', '--tile-hover'], ['--ink', '--panel'], ['--ink', '--surface'],
    ['--body-text', '--bg'], ['--body-text', '--tile'], ['--body-text', '--panel'],
    ['--muted', '--bg'], ['--muted', '--tile'], ['--muted', '--tile-hover'], ['--muted', '--panel'], ['--muted', '--surface'],
    ['--link', '--bg'], ['--link', '--tile'], ['--link', '--tile-hover'], ['--link', '--panel'],
    ['--on-strong', '--strong'], ['--brand', '--bg'],
    ['--danger', '--bg'], ['--danger', '--tile'], ['--danger', '--panel'], ['--danger', '--surface'],
    ['--success', '--bg'], ['--success', '--tile'], ['--success', '--panel'],
    ['--on-accent', '--accent'],
    ['--on-friend-1', '--friend-1'], ['--on-friend-2', '--friend-2'], ['--on-friend-3', '--friend-3'],
  ])('%s on %s reaches 4.5:1 in the dark', (fg, bg) => expect(contrastRatio(darkPalette[fg], darkPalette[bg])).toBeGreaterThanOrEqual(4.5));

  it.each([
    ['--focus', '--bg'], ['--focus', '--tile'], ['--focus', '--panel'], ['--focus', '--surface'],
    ['--strong', '--bg'], ['--rail-icon', '--bg'], ['--rail-icon', '--panel'],
    ['--tagline-1', '--bg'], ['--tagline-2', '--bg'], ['--tagline-3', '--bg'],
    // A friend's disc stands out from the page and from the slip it sits on.
    ['--friend-1', '--bg'], ['--friend-2', '--bg'], ['--friend-3', '--bg'], ['--friend-3', '--surface'], ['--friend-2', '--surface'],
  ])('%s on %s reaches 3:1 in the dark', (fg, bg) => expect(contrastRatio(darkPalette[fg], darkPalette[bg])).toBeGreaterThanOrEqual(3));

  it('gives every colour the light palette has a dark one, so nothing is left cream', () => {
    const light = css.slice(0, css.indexOf(':root[data-theme="light"]'));
    const named = [...light.matchAll(/(--[a-z0-9-]+):/g)].map(match => match[1]);
    // Fonts and the easing curve are the same in both.
    const same = new Set(['--ease-out', '--display', '--font']);
    for (const name of named.filter(name => !same.has(name))) expect(darkToken(name), name).toBeDefined();
  });

  /** What a rule sets, as written: every `--name: value;` between the braces that follow `selector`. */
  const declarations = (from: string, selector: string) => {
    const start = css.indexOf(selector, css.indexOf(from));
    return [...css.slice(css.indexOf('{', start), css.indexOf('}', start)).matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map(match => `${match[1]}: ${match[2].trim()}`);
  };

  it('writes the dark colours once for a page set to dark, and again, word for word, for a device set to dark with no script', () => {
    const chosen = declarations(DARK_BLOCK, DARK_BLOCK);
    expect(chosen.length).toBeGreaterThan(20);
    expect(declarations(DEVICE_BLOCK, ':root:not([data-theme])')).toEqual(chosen);
  });

  it('lets a choice beat the device: the device only decides while the page has been given no theme', () => {
    expect(css).toMatch(/\(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme\]\) \{/);
    expect(css).not.toMatch(/\(prefers-color-scheme: dark\) \{\s*:root \{/);
  });

  // Paper is white whichever theme the page is in, and cream writing can't be read on it.
  it('keeps the dark colours to the screen, so a dark page prints in the light ones', () => {
    expect(css).toMatch(/@media screen \{\s*:root\[data-theme="dark"\] \{/);
    expect(css).toMatch(/@media screen and \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme\]\) \{/);
  });

  it('tells the browser which of the two the page is in, so scrollbars and form controls follow the choice and not the device', () => {
    expect(css).toMatch(/:root\[data-theme="light"\] \{\s*color-scheme: light;/);
    expect(css).toMatch(/:root\[data-theme="dark"\] \{\s*color-scheme: dark;/);
    expect(css).toMatch(/:root:not\(\[data-theme\]\) \{\s*color-scheme: dark;/);
  });

  it('keeps the colours the script puts on the browser bar the same as the page colour in each theme', () => {
    expect(THEME_COLORS).toEqual({ light: palette['--bg'], dark: darkPalette['--bg'] });
  });

  it('supports both appearances, and tells the browser so', () => {
    expect(css).toMatch(/color-scheme:\s*light dark;/);
    const head = readFileSync('src/components/BaseHead.astro', 'utf8');
    expect(head).toContain('<meta name="color-scheme" content="light dark" />');
    expect(head).toContain(`<meta name="theme-color" content="${palette['--bg']}" media="(prefers-color-scheme: light)" />`);
    expect(head).toContain(`<meta name="theme-color" content="${darkPalette['--bg']}" media="(prefers-color-scheme: dark)" />`);
  });
});

// Ink on paper: red says "this ends something or is owed", green "done", amber "needs you or maybe", blue "for your information".
// Each ink is writing, so it must be readable on every surface it can sit on and on its own wash; the writing inside a wash
// stays --ink. Both appearances are checked, since the same names are turned over for dark.
const mix = (a: string, b: string, p: number) => {
  const channels = (hex: string) => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
  const [x, y] = [channels(a), channels(b)];
  return `#${x.map((value, i) => Math.round(value * p + y[i] * (1 - p)).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
};

describe.each([['light', palette], ['dark', darkPalette]] as const)('ink and tint tokens in %s', (theme, p) => {
  it.each(['danger', 'success', 'warn', 'info'])('--%s reads on every surface and on its own wash, and --ink reads on that wash', kind => {
    for (const surface of ['--bg', '--tile', '--panel', '--surface'])
      expect(contrastRatio(p[`--${kind}`], p[surface]), `--${kind} on ${surface}`).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(p[`--${kind}`], p[`--${kind}-tint`]), `--${kind} on its wash`).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(p['--ink'], p[`--${kind}-tint`]), '--ink on the wash').toBeGreaterThanOrEqual(4.5);
  });

  // The highlighter's amber over the page, as strong as the quietest writing in a row can bear: less in the dark, where amber glows.
  it('washes what a button press changed in the highlight colour, and everything a row writes reads on it', () => {
    expect(p['--lit']).toBe(mix(p['--accent'], p['--bg'], theme === 'light' ? 0.28 : 0.2));
    for (const ink of ['--ink', '--body-text', '--muted', '--link', '--danger', '--success', '--warn'])
      expect(contrastRatio(p[ink], p['--lit']), `${ink} on --lit`).toBeGreaterThanOrEqual(4.5);
  });

  it("writes legibly on a pressed Going and a pressed Can't go", () => {
    expect(contrastRatio(p['--on-strong'], p['--success'])).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(p['--on-strong'], p['--danger'])).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps --danger readable on the 5% deeper wash a red button takes when hovered or open', () => {
    expect(contrastRatio(p['--danger'], mix(p['--danger'], p['--danger-tint'], 0.05))).toBeGreaterThanOrEqual(4.5);
  });
});
