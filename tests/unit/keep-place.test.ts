import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initKeepPlace, placeKept, settlePlace } from '../../src/scripts/keep-place';
import { CALLED_OFF } from '../../src/scripts/send-failed';

/**
 * A page that comes back after a button press stays where it was on the screen. The page router says what is going on with events, sent
 * here by hand, and always goes to the top of the page it has swapped in, just before `astro:after-swap`.
 *
 * Nothing is laid out in these tests, so each element says where it is on its page (`data-y`), and the screen is where the page is
 * scrolled to.
 */

const HERE = 'http://localhost/events/e/bills/b';
let scrolled = 0;

const main = (html: string) => `<main class="page"><div class="page-body">${html}</div></main>`;
const page = (html: string) => { document.body.innerHTML = main(html); };
const q = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
/** Where an element is on the screen now. */
const onScreen = (selector: string) => q(selector).getBoundingClientRect().top;

/** One change of page, as the router goes about it. `meanwhile` is what the person does while the answer is on its way. */
function change(control: Element | null, html: string, { to = HERE, posted = true, meanwhile = () => {} } = {}): void {
  document.dispatchEvent(Object.assign(new Event('astro:before-preparation', { cancelable: true }), {
    formData: posted ? new FormData() : undefined, sourceElement: control ?? undefined, from: new URL(HERE), to: new URL(HERE),
  }));
  meanwhile();
  const swap = Object.assign(new Event('astro:before-swap'), {
    from: new URL(HERE), to: new URL(to), swap: () => { document.body.innerHTML = main(html); },
  });
  document.dispatchEvent(swap);
  swap.swap();
  scrolled = 0;
  document.dispatchEvent(new Event('astro:after-swap'));
}
const press = (selector: string, html: string, options?: Parameters<typeof change>[2]) => change(q(selector), html, options);
const REFUSED = { to: `${HERE}?_action=bills.act` };

beforeEach(() => {
  scrolled = 0;
  document.body.innerHTML = '';
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const top = Number(this.dataset?.y ?? 0) - scrolled;
    const height = Number(this.dataset?.h ?? 40);
    return { top, bottom: top + height, height } as DOMRect;
  });
  Element.prototype.scrollIntoView = function (this: HTMLElement) { scrolled = Math.max(0, Number(this.dataset.y ?? 0) - 100); };
  window.scrollBy = (({ top }: ScrollToOptions) => { scrolled = Math.max(0, scrolled + (top ?? 0)); }) as never;
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scrolled });
  initKeepPlace();
});
afterEach(() => { vi.restoreAllMocks(); });

const button = (y: number, words = 'Send', hidden = 'op=x', attrs = '') => {
  const [name, value] = hidden.split('=');
  return `<form method="POST" action="?_action=bills.act"><input type="hidden" name="${name}" value="${value}"><button data-y="${y}" ${attrs}>${words}</button></form>`;
};
const row = (id: string, y: number, inside = '') => `<li data-row="people:${id}" data-y="${y}">${id}${inside}</li>`;

describe('where the page goes', () => {
  it('keeps the button that was pressed where it was on the screen', () => {
    page(button(1500));
    scrolled = 1200;
    press('button', button(1650));
    expect(placeKept()).toBe(true);
    expect(onScreen('button')).toBe(300);
  });
  it('goes by where the person has scrolled to by the time the answer comes, not by where they pressed', () => {
    page(button(1500));
    scrolled = 1200;
    press('button', button(1500), { meanwhile: () => { scrolled = 1350; } });
    expect(onScreen('button')).toBe(150);
  });
  it('keeps the form when its button says something else now', () => {
    page(`<form action="?_action=events.mute" data-y="1500"><input type="hidden" name="muted" value="yes"><button data-y="1540">Mute this event</button></form>`);
    scrolled = 1200;
    press('button', `<form action="?_action=events.mute" data-y="1700"><input type="hidden" name="muted" value="no"><button data-y="1740">Unmute this event</button></form>`);
    expect(onScreen('form')).toBe(300);
  });
  it('keeps the row when the form in it has gone', () => {
    page(`<ul>${row('Fariq', 1500, button(1540, 'Approve'))}</ul>`);
    scrolled = 1200;
    press('button', `<ul>${row('Fariq', 1400)}</ul>`);
    expect(onScreen('li')).toBe(300);
  });
  it('keeps the row above one that has gone, and the row below when it was the first', () => {
    page(`<ul>${row('Aina', 1400)}${row('Fariq', 1500, button(1540))}${row('Mei', 1600)}</ul>`);
    scrolled = 1200;
    press('button', `<ul>${row('Aina', 1420)}${row('Mei', 1520)}</ul>`);
    expect(onScreen('[data-row="people:Aina"]')).toBe(200);

    page(`<ul>${row('Fariq', 1500, button(1540))}${row('Mei', 1600)}</ul>`);
    scrolled = 1200;
    press('button', `<ul>${row('Mei', 1500)}</ul>`);
    // Mei takes the place Fariq had.
    expect(onScreen('[data-row="people:Mei"]')).toBe(300);
  });
  it('looks only at rows of the same list for a neighbour', () => {
    page(`<ul><li data-row="items:tea" data-y="1400"></li>${row('Fariq', 1500, button(1540))}</ul>`);
    scrolled = 1200;
    press('button', '<ul><li data-row="items:tea" data-y="1400"></li></ul>');
    expect(placeKept()).toBe(false);
  });
  it('keeps the panel the button was in, closed now, by the words on it', () => {
    page(`<details data-panel="post-update" data-y="1500" open><summary>Post an update</summary>${button(1700)}</details>`);
    scrolled = 1200;
    press('button', `<details data-panel="post-update" data-y="1450"><summary>Post an update</summary>${button(1700)}</details>`);
    expect(onScreen('details')).toBe(300);
  });
  it('keeps the section by its heading when nothing in it is the same', () => {
    page(`<section aria-labelledby="items-heading" data-y="1400" data-h="400">${button(1500, 'Read the items')}</section>`);
    scrolled = 1200;
    press('button', '<section aria-labelledby="items-heading" data-y="1350" data-h="400"></section>');
    expect(onScreen('section')).toBe(200);
  });
  it('starts at the top when none of it is left: the page has become another one', () => {
    page(button(1500, 'Close bill', 'op=close'));
    scrolled = 1200;
    press('button', button(900, 'Reopen bill', 'op=reopen'));
    expect(placeKept()).toBe(false);
    expect(scrolled).toBe(0);
  });
  it('stays at the top for someone who is at the top', () => {
    page(button(300));
    press('button', button(370));
    expect(placeKept()).toBe(true);
    expect(scrolled).toBe(0);
  });
  it('brings what is left back on screen when the button was a long way down it', () => {
    page(`<section aria-labelledby="items-heading" data-y="400" data-h="1600">${button(1900, 'Stop splitting by item')}</section>`);
    scrolled = 1500;
    press('button', '<section aria-labelledby="items-heading" data-y="400" data-h="100"></section>');
    expect(onScreen('section')).toBeGreaterThanOrEqual(0);
  });
  it('leaves someone who scrolled away while they waited where they went', () => {
    page(`<section aria-labelledby="items-heading" data-y="400" data-h="1600">${button(500)}</section>`);
    scrolled = 200;
    press('button', '<section aria-labelledby="items-heading" data-y="400" data-h="1600"></section>', { meanwhile: () => { scrolled = 3000; } });
    expect(scrolled).toBe(3000);
  });

  it('keeps what is at the top of the screen for a button in the bar that follows it', () => {
    const bar = '<div data-place="screen" data-y="0" data-h="0"></div>';
    page(`<div data-place="screen" data-y="1208" data-h="50">${button(1210, 'Approve all waiting')}</div>
      <ul>${row('Aina', 1100)}${row('Fariq', 1270)}${row('Mei', 1440)}</ul>`);
    scrolled = 1200;
    press('button', `${bar}<ul>${row('Aina', 1100)}${row('Fariq', 1170)}${row('Mei', 1240)}</ul>`);
    expect(onScreen('[data-row="people:Fariq"]')).toBe(70);
  });

  it('moves once more when the page’s own scripts have moved things, unless the person has scrolled since', () => {
    page(button(1500));
    scrolled = 1200;
    press('button', button(1500));
    q('button').dataset.y = '1550';
    settlePlace();
    expect(onScreen('button')).toBe(300);

    page(button(1500));
    scrolled = 1200;
    press('button', button(1500));
    q('button').dataset.y = '1550';
    scrolled = 1000;
    settlePlace();
    expect(scrolled).toBe(1000);
  });
});

describe('what is not a press on this page', () => {
  const before = button(1500) + '<a href="/events">Events</a>';
  it.each([
    ['a link', 'a', { posted: false }],
    ['a form that lands on another page', 'button', { to: 'http://localhost/events/e' }],
  ] as const)('%s starts the new page at its top', (_, control, options) => {
    page(before);
    scrolled = 1200;
    press(control, before, options);
    expect(placeKept()).toBe(false);
    expect(scrolled).toBe(0);
  });
  it('a change that was called off is forgotten', () => {
    page(before);
    scrolled = 1200;
    document.dispatchEvent(Object.assign(new Event('astro:before-preparation'), { formData: new FormData(), sourceElement: q('button') }));
    document.dispatchEvent(new Event(CALLED_OFF));
    const swap = Object.assign(new Event('astro:before-swap'), { from: new URL(HERE), to: new URL(HERE), swap: () => {} });
    document.dispatchEvent(swap);
    swap.swap();
    expect(placeKept()).toBe(false);
  });
  it('one press after another goes by the last', () => {
    page(`<ul>${row('Fariq', 1500, button(1540, 'Approve', 'who=f'))}${row('Mei', 1700, button(1740, 'Approve', 'who=m'))}</ul>`);
    scrolled = 1200;
    document.dispatchEvent(Object.assign(new Event('astro:before-preparation'), { formData: new FormData(), sourceElement: q('button') }));
    press('[data-row="people:Mei"] button', `<ul>${row('Fariq', 1500)}${row('Mei', 1580)}</ul>`);
    expect(onScreen('[data-row="people:Mei"]')).toBe(500);
  });
});

describe('the keyboard', () => {
  it('goes back to the button that was pressed', () => {
    page(button(300) + button(400, 'Other', 'op=y'));
    press('button', button(300) + button(400, 'Other', 'op=y'));
    expect(document.activeElement).toBe(q('button'));
  });
  it('never goes to a different button: a second Enter would do something else', () => {
    page(`<ul>${row('Fariq', 300, button(340, 'Not on this bill', 'op=notOnBill'))}</ul>`);
    press('button', `<ul>${row('Fariq', 300, button(340, 'Put back', 'op=putBack'))}</ul>`);
    expect(document.activeElement).toBe(q('li'));
  });
  it('stays off the same form’s button once that says something else: Enter on Unmute would undo Mute', () => {
    const mute = (muted: string, words: string) => button(300, words, `muted=${muted}`);
    page(mute('yes', 'Mute this event'));
    press('button', mute('no', 'Unmute this event'));
    expect(document.activeElement).toBe(q('form'));
  });
  it('goes to the words on a panel that has closed', () => {
    page(`<details data-panel="remove" open><summary>Remove</summary>${button(300)}</details>`);
    press('button', `<details data-panel="remove"><summary>Remove</summary>${button(300)}</details>`);
    expect(document.activeElement).toBe(q('summary'));
  });
  it('passes by a button that can’t be pressed any more', () => {
    page(button(300));
    press('button', button(300, 'Send', 'op=x', 'disabled'));
    expect(document.activeElement).toBe(q('form'));
  });
  it('stays with someone who has gone on typing', () => {
    const note = '<form action="?_action=y"><input name="note" data-y="500"></form>';
    page(button(300) + note);
    press('button', button(300) + note, { meanwhile: () => q('[name="note"]').focus() });
    expect(document.activeElement).toBe(q('[name="note"]'));
  });
  it('goes to the field that has to be put right', () => {
    const form = (wrong: string) => `<form action="?_action=x"><div class="field" data-y="100"><input name="title" ${wrong}></div><button data-y="1500">Create event</button></form>`;
    page(form(''));
    scrolled = 1200;
    press('button', form('aria-invalid="true"'), REFUSED);
    expect(document.activeElement).toBe(q('[name="title"]'));
    expect(scrolled).toBeLessThan(140);
  });
});

describe('what changed', () => {
  const people = (mei: string, siti: string) => `<ul><li data-row="people:mei" data-y="1500">Mei ${mei}${button(1540, 'Approve', 'who=m')}</li><li data-row="people:siti" data-y="1700">Siti ${siti}</li></ul>`;
  const lit = () => [...document.querySelectorAll<HTMLElement>('.lit')].map(one => one.dataset.row);

  it('lights up once the press has gone through', () => {
    page(people('Waiting', 'Waiting'));
    scrolled = 1200;
    press('button', people('Approved', 'Waiting'));
    expect(lit()).toEqual(['people:mei']);
  });
  it('stays dark after a refusal, which changed nothing', () => {
    page(people('RM 10.00', 'Waiting'));
    scrolled = 1200;
    press('button', people('RM 42.00', 'Waiting'), REFUSED);
    expect(lit()).toEqual([]);
  });
  it('stays dark on a page that has become another one', () => {
    page(button(1500, 'Close bill', 'op=close') + people('Approved', 'Approved'));
    scrolled = 1200;
    press('button', people('RM 12.00', 'RM 13.00'));
    expect(placeKept()).toBe(false);
    expect(lit()).toEqual([]);
  });
});

describe('the message', () => {
  const said = (y: number) => `<p class="notice notice-done" role="status" data-y="${y}">Nudge sent.</p>`;
  it('comes to someone further down the page, which stays where it was', () => {
    page(button(1500));
    scrolled = 1200;
    press('button', said(100) + button(1550), { to: `${HERE}?nudged=1` });
    expect(q('[data-message-bar] [role="status"]').textContent).toBe('Nudge sent.');
    expect(onScreen('form button')).toBe(300);
  });
  it('is put away by the next press, or by going anywhere else', () => {
    page(button(1500));
    scrolled = 1200;
    press('button', said(100) + button(1550), { to: `${HERE}?nudged=1` });
    document.dispatchEvent(new Event('astro:before-preparation'));
    expect(q('[data-message-bar]')).toBeNull();
  });
});
