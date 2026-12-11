export type Theme = 'light' | 'dark';

/** Where the browser keeps the choice made with the light and dark button. */
export const THEME_KEY = 'theme';

/**
 * The browser bar's colour in each theme: the page's own, so the bar and the page read as one.
 * tests/unit/tokens.test.ts pins both to --bg in src/styles/tokens.css.
 */
export const THEME_COLORS: Record<Theme, string> = { light: '#FDF7EA', dark: '#1B1D15' };

/**
 * Which theme to show: the one the person chose with the button, or while they have chosen none, the one their device is set to.
 * Anything stored that isn't one of the two words (an old or hand-edited value) counts as no choice.
 * The script in BaseHead.astro that runs before the first paint does the same; tests/components/theme-toggle.test.ts holds them together.
 */
export function resolveTheme(stored: string | null, prefersDark: boolean): Theme {
  if (stored === 'dark' || stored === 'light') return stored;
  return prefersDark ? 'dark' : 'light';
}
