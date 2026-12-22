import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { FADE_MS, initProgress, SHOW_AFTER_MS } from '../../src/scripts/progress';
import { CALLED_OFF } from '../../src/scripts/send-failed';

/** The thin bar across the top while a page change is on its way. */

const bar = () => document.querySelector<HTMLElement>('.nav-progress');

beforeEach(() => {
  vi.useFakeTimers();
  document.documentElement.removeAttribute('data-progress-ready');
  document.querySelectorAll('.nav-progress').forEach(element => element.remove());
});
afterEach(() => { vi.useRealTimers(); });

describe('initProgress', () => {
  it('waits a moment before showing, so a quick change never flashes it', () => {
    initProgress();
    document.dispatchEvent(new Event('astro:before-preparation'));
    vi.advanceTimersByTime(SHOW_AFTER_MS - 1);
    expect(bar()).toBeNull();
    document.dispatchEvent(new Event('astro:page-load'));
    vi.advanceTimersByTime(SHOW_AFTER_MS * 5);
    expect(bar()).toBeNull();
  });

  it('never shows for a change called off before it would have', () => {
    initProgress();
    document.dispatchEvent(new Event('astro:before-preparation'));
    document.dispatchEvent(new Event(CALLED_OFF));
    vi.advanceTimersByTime(SHOW_AFTER_MS * 5);
    expect(bar()).toBeNull();
  });

  it('goes, without filling, when the change is called off: nothing arrived', () => {
    initProgress();
    document.dispatchEvent(new Event('astro:before-preparation'));
    vi.advanceTimersByTime(SHOW_AFTER_MS);
    document.dispatchEvent(new Event(CALLED_OFF));
    expect(bar()!.classList.contains('active')).toBe(false);
    expect(bar()!.classList.contains('done')).toBe(false);
  });

  it('shows while the next page is slow, then fills and goes away when it arrives', () => {
    initProgress();
    document.dispatchEvent(new Event('astro:before-preparation'));
    vi.advanceTimersByTime(SHOW_AFTER_MS);
    expect(bar()!.classList.contains('active')).toBe(true);
    expect(bar()!.getAttribute('aria-hidden')).toBe('true');
    document.dispatchEvent(new Event('astro:after-swap'));
    expect(bar()!.classList.contains('done')).toBe(true);
    vi.advanceTimersByTime(FADE_MS);
    expect(bar()!.classList.contains('active')).toBe(false);
    expect(bar()!.classList.contains('done')).toBe(false);
  });

  it('lives on the root element, which a page change keeps, and is made once', () => {
    initProgress();
    initProgress();
    document.dispatchEvent(new Event('astro:before-preparation'));
    vi.advanceTimersByTime(SHOW_AFTER_MS);
    document.dispatchEvent(new Event('astro:page-load'));
    vi.advanceTimersByTime(FADE_MS);
    document.dispatchEvent(new Event('astro:before-preparation'));
    vi.advanceTimersByTime(SHOW_AFTER_MS);
    expect(document.querySelectorAll('.nav-progress')).toHaveLength(1);
    expect(bar()!.parentElement).toBe(document.documentElement);
  });

  it('starts again from nothing when a second change comes straight after the first', () => {
    initProgress();
    document.dispatchEvent(new Event('astro:before-preparation'));
    vi.advanceTimersByTime(SHOW_AFTER_MS);
    document.dispatchEvent(new Event('astro:page-load'));
    // Before the fade ends, another change begins: the bar is put away with the first, so it is not left half faded for the second.
    expect(bar()!.classList.contains('done')).toBe(true);
    document.dispatchEvent(new Event('astro:before-preparation'));
    vi.advanceTimersByTime(FADE_MS);
    expect(bar()!.classList.contains('active')).toBe(true);
    expect(bar()!.classList.contains('done')).toBe(false);
  });
});
