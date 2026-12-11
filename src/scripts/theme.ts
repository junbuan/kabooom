import { THEME_COLORS, THEME_KEY, resolveTheme, type Theme } from '../lib/theme';

const BUTTON = '.theme-btn';
/** What the button's label says: the theme the page is in now. (Its accessible name stays "Dark mode"; pressed means dark is on.) */
const LABELS: Record<Theme, string> = { light: 'Light mode', dark: 'Dark mode' };
/** How long the colours take to ease across, a little longer than the 350 ms the CSS gives them (src/styles/transitions.css). */
const EASE_MS = 400;

const root = () => document.documentElement;

/** The theme the page is in now, as the pre-paint script in BaseHead.astro, or an earlier call here, left it. */
export function currentTheme(): Theme {
  return root().dataset.theme === 'dark' ? 'dark' : 'light';
}

function savedChoice(): string | null {
  try {
    return localStorage.getItem(THEME_KEY);
  } catch {
    // A browser that won't let the page read what it kept: no choice, so the device decides.
    return null;
  }
}

function saveChoice(theme: Theme): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Nowhere to keep it: the choice holds until the page is closed.
  }
}

/** The browser's own bar takes the page's colour, in the theme the page is in, not the device's. */
function paintBar(doc: Document, theme: Theme): void {
  for (const meta of doc.querySelectorAll('meta[name="theme-color"]')) meta.setAttribute('content', THEME_COLORS[theme]);
}

/** Puts every light and dark button in line with the theme: pressed means dark is on. */
function syncButtons(theme: Theme): void {
  for (const button of document.querySelectorAll(BUTTON)) {
    button.setAttribute('aria-pressed', String(theme === 'dark'));
    const label = button.querySelector('.label');
    if (label) label.textContent = LABELS[theme];
  }
}

let easing: ReturnType<typeof setTimeout> | undefined;

/** Turns the page light or dark. `animate` eases the colours across, which is for a change you can watch, not for the first paint. */
export function applyTheme(theme: Theme, options: { animate?: boolean; reduceMotion?: boolean } = {}): void {
  const reduceMotion = options.reduceMotion ?? matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (options.animate && !reduceMotion) {
    root().classList.add('theme-switching');
    clearTimeout(easing);
    easing = setTimeout(() => root().classList.remove('theme-switching'), EASE_MS);
  }
  root().dataset.theme = theme;
  paintBar(document, theme);
  syncButtons(theme);
}

let stop: (() => void) | undefined;

/**
 * Makes the light and dark button work, and keeps the page in the theme across page changes. The theme itself is already on the
 * page by now: a small script in the head chose it before the first paint, so nobody sees the wrong colours first.
 * Safe to call again (it lets go of its earlier listeners); `device` is the browser's own report of a dark appearance.
 */
export function initTheme(device: MediaQueryList = matchMedia('(prefers-color-scheme: dark)')): void {
  stop?.();
  // A choice made on this page, which holds even where the browser keeps nothing: the device only decides until there is one.
  // (A stored value that is not one of the two words is no choice, here as in resolveTheme.)
  const kept = savedChoice();
  let chosen: Theme | null = kept === 'dark' || kept === 'light' ? kept : null;
  applyTheme(resolveTheme(chosen, device.matches));

  const onPress = (event: Event) => {
    if (!(event.target as Element | null)?.closest?.(BUTTON)) return;
    const next: Theme = currentTheme() === 'dark' ? 'light' : 'dark';
    chosen = next;
    saveChoice(next);
    applyTheme(next, { animate: true });
  };
  const onDevice = (event: { matches: boolean }) => {
    if (chosen === null) applyTheme(event.matches ? 'dark' : 'light', { animate: true });
  };
  // The next page arrives as a bare document with no theme (the server doesn't know it), and swapping it in would turn this one
  // back to the device's: so the page about to be swapped in is given the theme first. Its browser-bar tags too, which makes
  // them match the ones in place, so they are kept and not replaced with the server's.
  const onBeforeSwap = (event: Event) => {
    const incoming = (event as Event & { newDocument: Document }).newDocument;
    incoming.documentElement.dataset.theme = currentTheme();
    paintBar(incoming, currentTheme());
  };
  // A page without the nav brings its own button, drawn by the server as "light".
  const onAfterSwap = () => syncButtons(currentTheme());

  document.addEventListener('click', onPress);
  device.addEventListener('change', onDevice);
  document.addEventListener('astro:before-swap', onBeforeSwap);
  document.addEventListener('astro:after-swap', onAfterSwap);
  stop = () => {
    document.removeEventListener('click', onPress);
    device.removeEventListener('change', onDevice);
    document.removeEventListener('astro:before-swap', onBeforeSwap);
    document.removeEventListener('astro:after-swap', onAfterSwap);
  };
}
