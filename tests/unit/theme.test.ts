import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { THEME_COLORS, THEME_KEY, resolveTheme } from '../../src/lib/theme';
import { applyTheme, initTheme } from '../../src/scripts/theme';

describe('resolveTheme', () => {
  it.each([
    ['dark', false, 'dark'],
    ['dark', true, 'dark'],
    ['light', true, 'light'],
    ['light', false, 'light'],
    [null, true, 'dark'],
    [null, false, 'light'],
    // Anything but the two words is no choice at all: the device decides.
    ['banana', true, 'dark'],
    ['', false, 'light'],
  ])('a stored %j with a dark device (%s) is %s', (stored, prefersDark, expected) => expect(resolveTheme(stored, prefersDark)).toBe(expected));
});

/** Just enough of a MediaQueryList for the script: the device's setting, and a way to flip it. */
function fakeDevice(dark: boolean) {
  const listeners = new Set<(event: { matches: boolean }) => void>();
  const media = {
    matches: dark,
    addEventListener: (_: string, listener: (event: { matches: boolean }) => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: (event: { matches: boolean }) => void) => listeners.delete(listener),
  };
  return {
    media: media as unknown as MediaQueryList,
    set(next: boolean) {
      media.matches = next;
      for (const listener of listeners) listener({ matches: next });
    },
    listening: () => listeners.size,
  };
}

const root = () => document.documentElement;
const click = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const themeColors = () => [...document.querySelectorAll('meta[name="theme-color"]')].map(meta => meta.getAttribute('content'));

function mountPage() {
  document.head.innerHTML = `
    <meta name="theme-color" content="#FDF7EA" media="(prefers-color-scheme: light)">
    <meta name="theme-color" content="#1B1D15" media="(prefers-color-scheme: dark)">`;
  document.body.innerHTML = `
    <button class="theme-btn" type="button" aria-label="Dark mode" aria-pressed="false"><span class="label" aria-hidden="true">Light mode</span></button>`;
}
const button = () => document.querySelector<HTMLButtonElement>('.theme-btn')!;
const label = () => button().querySelector('.label')!.textContent;

beforeEach(() => {
  localStorage.clear();
  delete root().dataset.theme;
  root().classList.remove('theme-switching');
  mountPage();
});
afterEach(() => vi.useRealTimers());

describe('applyTheme', () => {
  it('marks the page, the browser bar and the button as dark', () => {
    applyTheme('dark');
    expect(root().dataset.theme).toBe('dark');
    expect(themeColors()).toEqual([THEME_COLORS.dark, THEME_COLORS.dark]);
    expect(button().getAttribute('aria-pressed')).toBe('true');
    expect(label()).toBe('Dark mode');
  });

  it('and back to light, with the browser bar following even where the device says dark', () => {
    applyTheme('dark');
    applyTheme('light');
    expect(root().dataset.theme).toBe('light');
    expect(themeColors()).toEqual([THEME_COLORS.light, THEME_COLORS.light]);
    expect(button().getAttribute('aria-pressed')).toBe('false');
    expect(label()).toBe('Light mode');
  });

  it('eases the colours across only when asked to, and only until they have arrived', () => {
    vi.useFakeTimers();
    applyTheme('dark');
    expect(root().classList.contains('theme-switching')).toBe(false);
    applyTheme('light', { animate: true });
    expect(root().classList.contains('theme-switching')).toBe(true);
    vi.advanceTimersByTime(500);
    expect(root().classList.contains('theme-switching')).toBe(false);
  });

  it('does not ease for someone who asked for less motion', () => {
    applyTheme('dark', { animate: true, reduceMotion: true });
    expect(root().classList.contains('theme-switching')).toBe(false);
    expect(root().dataset.theme).toBe('dark');
  });
});

describe('initTheme', () => {
  it('follows a dark device until a choice is made', () => {
    const device = fakeDevice(true);
    initTheme(device.media);
    expect(root().dataset.theme).toBe('dark');
    expect(button().getAttribute('aria-pressed')).toBe('true');
  });

  it('follows the saved choice over the device', () => {
    localStorage.setItem(THEME_KEY, 'light');
    initTheme(fakeDevice(true).media);
    expect(root().dataset.theme).toBe('light');
  });

  it('does not take a stored value that is not a theme for a choice: the device is still followed', () => {
    localStorage.setItem(THEME_KEY, 'banana');
    const device = fakeDevice(false);
    initTheme(device.media);
    expect(root().dataset.theme).toBe('light');
    device.set(true);
    expect(root().dataset.theme).toBe('dark');
  });

  it('flips the page and remembers it when the button is pressed', () => {
    initTheme(fakeDevice(false).media);
    click(button());
    expect(root().dataset.theme).toBe('dark');
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
    click(button());
    expect(root().dataset.theme).toBe('light');
    expect(localStorage.getItem(THEME_KEY)).toBe('light');
  });

  it('hears a press on the icon inside the button, not only on the button', () => {
    initTheme(fakeDevice(false).media);
    click(button().querySelector('.label')!);
    expect(root().dataset.theme).toBe('dark');
  });

  it('ignores presses elsewhere', () => {
    initTheme(fakeDevice(false).media);
    click(document.body);
    expect(root().dataset.theme).toBe('light');
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
  });

  it('follows the device when it changes, until a choice is made', () => {
    const device = fakeDevice(false);
    initTheme(device.media);
    device.set(true);
    expect(root().dataset.theme).toBe('dark');
    click(button());
    expect(root().dataset.theme).toBe('light');
    device.set(true);
    expect(root().dataset.theme).toBe('light');
  });

  it('still works when the browser will not keep a choice', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    initTheme(fakeDevice(false).media);
    click(button());
    expect(root().dataset.theme).toBe('dark');
    setItem.mockRestore();
    getItem.mockRestore();
  });

  it('carries the theme into the page that is about to replace this one', () => {
    initTheme(fakeDevice(false).media);
    click(button());
    const next = new DOMParser().parseFromString(
      '<html lang="en"><head><meta name="theme-color" content="#FDF7EA" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#1B1D15" media="(prefers-color-scheme: dark)"></head><body></body></html>',
      'text/html',
    );
    const event = new Event('astro:before-swap') as Event & { newDocument: Document };
    event.newDocument = next;
    document.dispatchEvent(event);
    expect(next.documentElement.dataset.theme).toBe('dark');
    expect([...next.querySelectorAll('meta[name="theme-color"]')].map(meta => meta.getAttribute('content'))).toEqual([THEME_COLORS.dark, THEME_COLORS.dark]);
  });

  it('brings a button that arrives with the next page in line with the theme', () => {
    initTheme(fakeDevice(true).media);
    // A page without the nav brings its own button, drawn by the server as "light".
    document.body.innerHTML = '<button class="theme-btn" type="button" aria-label="Dark mode" aria-pressed="false"><span class="label" aria-hidden="true">Light mode</span></button>';
    document.dispatchEvent(new Event('astro:after-swap'));
    expect(button().getAttribute('aria-pressed')).toBe('true');
    expect(label()).toBe('Dark mode');
  });

  it('can be set up twice without answering a press twice', () => {
    const device = fakeDevice(false);
    initTheme(device.media);
    initTheme(device.media);
    click(button());
    expect(root().dataset.theme).toBe('dark');
    expect(device.listening()).toBe(1);
  });
});
