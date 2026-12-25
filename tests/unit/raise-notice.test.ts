import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { putAwayMessage, screenBand, showMessage } from '../../src/scripts/raise-notice';

/**
 * A page that stays where it was can have its message out of sight, usually up at its top. The message then comes to the person, and the
 * page only moves for a field that has to be put right.
 */

/** Says where `selector` is on the screen, since nothing is laid out in these tests. */
function at(selector: string, top: number, height = 40): void {
  document.querySelector(selector)!.getBoundingClientRect = () => ({ top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) });
}
const page = (html: string) => { document.body.innerHTML = `<main class="page"><div class="page-body">${html}</div></main>`; };
const bar = () => document.querySelector<HTMLElement>('[data-message-bar]');
const NOTICE = '<p class="notice notice-done" role="status"><span class="notice-text">Nudge sent.</span></p>';
const scrolledTo = vi.fn();

beforeEach(() => {
  scrolledTo.mockReset();
  document.documentElement.removeAttribute('style');
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
  Element.prototype.scrollIntoView = function (this: Element, options) { scrolledTo(this, options); };
  window.scrollBy = vi.fn() as never;
});
afterEach(() => { vi.restoreAllMocks(); });

describe('screenBand', () => {
  it('is the screen between what floats over it: the nav, and the bar that follows a bill', () => {
    page('<div class="next-step" data-place="screen"></div>');
    at('.next-step', 0, 0);
    expect(screenBand()).toEqual({ top: 0, bottom: innerHeight });
    document.documentElement.style.setProperty('--nav-clear', '88px');
    document.documentElement.style.setProperty('scroll-padding-bottom', '132px');
    expect(screenBand()).toEqual({ top: 88, bottom: innerHeight - 132 });
    at('.next-step', 96, 50);
    expect(screenBand().top).toBe(146);
  });
});

describe('a message out of sight', () => {
  it.each([['above', -300], ['below', 5000]])('%s the screen comes to the top of it, the same one, with a way to put it away', (_, top) => {
    page(`${NOTICE}<div id="rest"></div>`);
    at('.notice', top);
    const message = document.querySelector('.notice')!;
    expect(showMessage()).toBeNull();
    expect(bar()!.contains(message)).toBe(true);
    expect(document.querySelector('.page-body')!.firstElementChild).toBe(bar());
    // Read out once, and only its own words: Close is beside it, not in it.
    expect([...document.querySelectorAll('[role="status"]')].map(status => status.textContent)).toEqual(['Nudge sent.']);
    // It wears the colour of the message without passing for one: whatever looks for a notice finds the message itself.
    expect(bar()!.dataset.kind).toBe('done');
    expect(document.querySelectorAll('.notice, .notice-done')).toHaveLength(1);
    const close = bar()!.querySelector('button')!;
    expect([close.type, close.textContent]).toEqual(['button', 'Close']);
    close.click();
    expect(bar()).toBeNull();
    expect(document.querySelector('.notice')).toBeNull();
    expect(scrolledTo).not.toHaveBeenCalled();
  });
  it('sits under the bar that is there already', () => {
    page(`<div class="next-step" data-place="screen"></div><div class="bill-page">${NOTICE}</div>`);
    at('.next-step', 8, 50);
    at('.notice', -300);
    Object.defineProperty(document.querySelector('.next-step'), 'offsetHeight', { value: 50 });
    showMessage();
    expect(document.querySelector('.next-step')!.nextElementSibling).toBe(bar());
    expect(bar()!.style.getPropertyValue('--under')).toBe('58px');
  });
  it('covered by the nav counts as out of sight', () => {
    page(NOTICE);
    document.documentElement.style.setProperty('--nav-clear', '88px');
    at('.notice', 60);
    showMessage();
    expect(bar()).not.toBeNull();
  });
  it('is never lost on a page without the usual parts', () => {
    document.body.innerHTML = `<main>${NOTICE}</main>`;
    at('.notice', -300);
    showMessage();
    expect(document.querySelector('main')!.firstElementChild).toBe(bar());
    expect(document.querySelector('[role="status"]')!.textContent).toBe('Nudge sent.');
  });
  it('takes a refusal written in red as well', () => {
    page('<p class="auth-error" role="alert">That invitation has been answered.</p>');
    at('.auth-error', -300);
    showMessage();
    expect(bar()!.dataset.kind).toBe('error');
    expect(bar()!.querySelector('[role="alert"]')!.textContent).toBe('That invitation has been answered.');
  });
});

describe('what is left where it is', () => {
  it('a message on screen', () => {
    page(NOTICE);
    at('.notice', 200);
    expect(showMessage()).toBeNull();
    expect(bar()).toBeNull();
  });
  it('a line that is always there, which has no role', () => {
    page('<p class="notice notice-error">This event was cancelled.</p>');
    at('.notice', -300);
    showMessage();
    expect(bar()).toBeNull();
  });
  it('a place for a message with nothing in it', () => {
    page('<p class="auth-error" role="alert"></p><div class="field"><input name="title"><p class="field-error"></p></div>');
    at('.auth-error', -300);
    expect(showMessage()).toBeNull();
    expect(bar()).toBeNull();
  });
  it('a message folded away', () => {
    page(`<details><summary>More</summary>${NOTICE}</details>`);
    at('.notice', -300);
    showMessage();
    expect(bar()).toBeNull();
  });
});

describe('a field to put right', () => {
  const fields = `<div class="field" id="title"><input name="title"><p class="field-error"></p></div>
    <div class="field" id="day"><input name="day" aria-invalid="true"><p class="field-error">Pick a date.</p></div>`;

  it('is brought on screen with its message, and handed back to be typed in', () => {
    page(NOTICE + fields);
    at('.notice', -300);
    at('#day', 5000);
    expect(showMessage()).toBe(document.querySelector('[name="day"]'));
    expect(scrolledTo).toHaveBeenCalledExactlyOnceWith(document.querySelector('#day'), { block: 'center', behavior: 'instant' });
    // It says what is wrong itself, so nothing floats over it.
    expect(bar()).toBeNull();
  });
  it('stays put when it is on screen', () => {
    page(fields);
    at('#day', 200);
    expect(showMessage()).toBe(document.querySelector('[name="day"]'));
    expect(scrolledTo).not.toHaveBeenCalled();
  });
  it('is found by its message when nothing else marks it', () => {
    page('<div class="field" id="slip"><input type="hidden" name="op"><input type="file" name="slip"><p class="field-error">That photo is too big.</p></div>');
    at('#slip', 200);
    expect(showMessage()).toBe(document.querySelector('[name="slip"]'));
  });
});

describe('putAwayMessage', () => {
  it('leaves the rest of the page where it is on the screen', () => {
    page(`${NOTICE}<div id="rest"></div>`);
    at('.notice', -300);
    showMessage();
    // The bar takes up 70px at the top of the page while it is there.
    document.querySelector('#rest')!.getBoundingClientRect = () => ({ top: bar() ? -930 : -1000 }) as DOMRect;
    putAwayMessage();
    expect(bar()).toBeNull();
    expect(window.scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -70, behavior: 'instant' });
  });
  it('is nothing when there is none', () => {
    page('<div></div>');
    expect(() => putAwayMessage()).not.toThrow();
    expect(window.scrollBy).not.toHaveBeenCalled();
  });
});
