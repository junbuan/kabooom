import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { takeWords } from '../../src/scripts/light-up';

/**
 * After a button press the page looks almost the same, so what the press changed is washed in amber for a moment. Only that: a page that
 * lights up all over says nothing.
 */

const page = (html: string) => { document.body.innerHTML = `<main>${html}</main>`; };
const q = (selector: string) => document.querySelector<HTMLElement>(selector)!;
const lit = () => [...document.querySelectorAll<HTMLElement>('.lit')].map(row => row.dataset.row);
const row = (name: string, html: string) => `<li data-row="${name}">${html}</li>`;
const form = (words: string) => `<form><button>${words}</button></form>`;

/** Presses the button in the row called `pressed`, and draws the page that comes back. */
function press(pressed: string | null, before: string, after: string): void {
  page(before);
  const lightUp = takeWords(pressed === null ? null : q(`[data-row="${pressed}"]`));
  page(after);
  lightUp();
}

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
});
afterEach(() => { vi.restoreAllMocks(); });

describe('what lights up', () => {
  it('is the row that was pressed, even if it says the same as before', () => {
    const list = row('invites:a', `a@example.com Sent ${form('Resend')}`) + row('invites:b', 'b@example.com Sent');
    press('invites:a', list, list);
    expect(lit()).toEqual(['invites:a']);
  });
  it('is any other row that says something else now', () => {
    press('items:satay',
      row('items:satay', form('Save')) + row('people:lim', 'Uncle Lim RM 30.00') + row('people:mei', 'Mei RM 11.00'),
      row('items:satay', form('Save')) + row('people:lim', 'Uncle Lim RM 46.00') + row('people:mei', 'Mei RM 11.00'));
    expect(lit()).toEqual(['items:satay', 'people:lim']);
  });
  it('is not a row that only offers other buttons, or has something else folded away', () => {
    press(null,
      row('people:mei', `Mei <span>Waiting</span> ${form('Approve')}<details><summary>Tick for them</summary>Tom yum</details>`),
      row('people:mei', `Mei\n  <span>Waiting</span><details open><summary>Tick for them</summary>Tom yum, Satay</details>`));
    expect(lit()).toEqual([]);
  });
  it('is a row that is new in a list that was there already, not a list that is new', () => {
    press(null,
      row('updates:1', 'Bring a jacket'),
      row('updates:2', 'Meet at 7') + row('updates:1', 'Bring a jacket') + row('items:tea', 'Teh tarik') + row('items:satay', 'Satay'));
    expect(lit()).toEqual(['updates:2']);
  });
  it('is nothing when the row that was pressed has gone', () => {
    press('members:mei', row('members:mei', 'Mei') + row('members:siti', 'Siti'), row('members:siti', 'Siti'));
    expect(lit()).toEqual([]);
  });
  it('is not a row nobody can see: it would light up whenever its fold was opened', () => {
    press(null, `<details open><summary>Show 4 more</summary>${row('members:mei', 'Mei')}</details>`, `<details><summary>Show 4 more</summary>${row('members:mei', 'Mei Tan')}</details>`);
    expect(lit()).toEqual([]);
  });
});

it('goes out by itself, and not when something inside the row has finished moving', () => {
  press('people:mei', row('people:mei', 'Mei Waiting'), row('people:mei', 'Mei Approved <b>!</b>'));
  q('b').dispatchEvent(new Event('animationend', { bubbles: true }));
  expect(lit()).toEqual(['people:mei']);
  q('[data-row]').dispatchEvent(new Event('animationend', { bubbles: true }));
  expect(lit()).toEqual([]);
});
