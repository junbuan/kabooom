import { allRows, findForm, findPanel, formKey, isShowing, listOf, panelKey, takeState } from './carry-over';
import { takeWords } from './light-up';
import { putAwayMessage, screenBand, showMessage } from './raise-notice';
import { CALLED_OFF } from './send-failed';

/**
 * Keeps a person's place when they press a button. Almost every button sends a form: the server does what it asks and draws the whole page
 * afresh, and the page router starts every page at its top. So a payer with eight meals to approve scrolled down to them eight times.
 * When the answer to a form is the page it was sent from, this puts that page back where it was on the screen, with its panels open and its
 * unsent typing (carry-over.ts), brings its message to the person (raise-notice.ts), and shows what changed (light-up.ts). Every other
 * change of page is left to the router.
 *
 * What was pressed is looked for on the page that comes back: the same button, or its form, or the nearest part around it that has a name.
 * When none of them is left, the page has become a different one (a bill that was closed), and it starts at its top like any other.
 *
 * Markup contract: `data-row` and `data-panel` (carry-over.ts), and
 *   data-place="screen"   the bar that follows the screen: a button in it has no place on the page to go back to
 * A <section aria-labelledby> needs no name of its own: it is known by its heading.
 */

const NAMED = '[data-row], details[data-panel], section[aria-labelledby], [data-place]';
const FOLLOWS = '[data-place="screen"]';

/** Something that can be found again on the page that comes back, and where on the screen it goes. */
interface Mark {
  find: () => HTMLElement | null;
  top: number;
}
/** What the page is held by. */
interface Hold {
  el: HTMLElement;
  top: number;
}

/** The router's event as a change starts. A form's fields are only on it when the form is posted. */
interface PreparationEvent extends Event {
  formData?: FormData;
  sourceElement?: Element;
}
interface SwapEvent extends Event {
  from: URL;
  to: URL;
  swap: () => void;
}

const topOf = (el: Element) => el.getBoundingClientRect().top;

/** Whether any of `el` is in the part of the screen that nothing floats over. */
function isOnScreen(el: Element): boolean {
  const { top, bottom } = screenBand();
  const box = el.getBoundingClientRect();
  return box.top < bottom && box.bottom > top;
}

const rowFinder = ({ dataset: { row: name } }: HTMLElement) => () => allRows().find(row => row.dataset.row === name) ?? null;

/** How a named part of the page is found again. For a row that has gone, by the row above it, or else the one below, which takes its place. */
function marksOf(el: HTMLElement): Mark[] {
  const top = topOf(el);
  if (el.dataset.row !== undefined) {
    const list = allRows().filter(row => listOf(row) === listOf(el) && isShowing(row));
    const at = list.indexOf(el);
    return [
      { find: rowFinder(el), top },
      ...list.slice(0, at).reverse().map(above => ({ find: rowFinder(above), top: topOf(above) })),
      ...list.slice(at + 1).map(below => ({ find: rowFinder(below), top })),
    ];
  }
  if (el instanceof HTMLDetailsElement) {
    const key = panelKey(el);
    return [{ find: () => findPanel(key), top }];
  }
  const same = el.dataset.place !== undefined ? `[data-place="${el.dataset.place}"]` : `section[aria-labelledby="${el.getAttribute('aria-labelledby')}"]`;
  return [{ find: () => document.querySelector<HTMLElement>(`main ${same}`), top }];
}

/** What a button is to the person pressing it: what it does, and what it says. */
const lookOf = (button: HTMLButtonElement) => [button.name, button.value, button.getAttribute('aria-label') ?? button.textContent?.trim()].join('\n');

/** What was pressed, from the button outwards. */
function trailOf(control: Element, form: HTMLFormElement): Mark[] {
  const key = formKey(form);
  const trail: Mark[] = [];
  if (control instanceof HTMLButtonElement && isShowing(control)) {
    const look = lookOf(control);
    trail.push({ find: () => [...(findForm(key)?.querySelectorAll('button') ?? [])].find(button => !button.disabled && lookOf(button) === look) ?? null, top: topOf(control) });
  }
  if (isShowing(form)) trail.push({ find: () => findForm(key), top: topOf(form) });
  for (let el = form.parentElement?.closest<HTMLElement>(NAMED); el; el = el.parentElement?.closest<HTMLElement>(NAMED)) {
    if (isShowing(el)) trail.push(...marksOf(el));
  }
  return trail;
}

/** What is at the top of the screen, from there down, and then whatever reaches up past it, the nearest first. */
function marksAtTop(): Mark[] {
  const { top, bottom } = screenBand();
  const parts = [...document.querySelectorAll<HTMLElement>(`main :is(${NAMED})`)]
    .filter(el => !el.closest(FOLLOWS) && isShowing(el) && isOnScreen(el))
    .map(el => ({ el, y: topOf(el) }));
  return [
    ...parts.filter(({ y }) => y >= top && y < bottom).sort((a, b) => a.y - b.y),
    ...parts.filter(({ y }) => y < top).sort((a, b) => b.y - a.y),
  ].flatMap(({ el }) => marksOf(el));
}

function firstLeft(marks: Mark[]): Hold | null {
  for (const { find, top } of marks) {
    const el = find();
    if (el && isShowing(el)) return { el, top };
  }
  return null;
}

/** Puts the keyboard on `el`, without moving the page. */
function giveFocus(el: HTMLElement): void {
  const target = (el instanceof HTMLDetailsElement && el.querySelector('summary')) || el;
  // A row or a section takes the focus only when it is given it, and Tab carries on from there.
  if (!target.matches('button, input, select, textarea, summary')) target.tabIndex = -1;
  target.focus({ preventScroll: true });
}

let installed = false;
/** What was pressed, until the page it was pressed on is replaced. */
let pressed: Element | null = null;
/** What the page that has come back is held by, until its own scripts have run. */
let held: Hold | null = null;
/** Set once a page has come back that answers a form sent from it, until it has been put in its place. */
let arrived: { focus: HTMLElement | null; wasAtTop: boolean; wasWatching: boolean } | null = null;
let placedAt = 0;

/** Whether the page being swapped in stays where it was, so that it doesn't fade in as a new one does (morph.ts). */
export const placeKept = () => held !== null;

function place(): void {
  if (held) scrollBy({ top: topOf(held.el) - held.top, behavior: 'instant' });
}

/**
 * Watches every change of page. Installed after the content swap (swap.ts), which it wraps, and before the page fade (morph.ts), which
 * asks it whether to fade.
 */
export function initKeepPlace(): void {
  if (installed) return;
  installed = true;

  document.addEventListener('astro:before-preparation', event => {
    const { formData, sourceElement } = event as PreparationEvent;
    putAwayMessage();
    held = null;
    arrived = null;
    pressed = formData && sourceElement ? sourceElement : null;
  });
  document.addEventListener(CALLED_OFF, () => { pressed = null; });

  document.addEventListener('astro:before-swap', event => {
    const change = event as SwapEvent;
    const control = pressed;
    pressed = null;
    const form = control?.closest('form');
    if (!control || !form || change.from.pathname !== change.to.pathname) return;
    // A refusal is drawn at the address the form was sent to. What went through has been sent on to a clean one.
    const went = !change.to.searchParams.has('_action');
    const swap = change.swap;
    change.swap = () => {
      // Measured now, not when the button was pressed: the person may have scrolled on while they waited.
      const trail = trailOf(control, form);
      const holds = control.closest(FOLLOWS) ? marksAtTop() : trail;
      const was = { wasAtTop: scrollY < 1, wasWatching: isOnScreen(control) };
      const putBack = takeState(form, went);
      const lightUp = takeWords(control.closest<HTMLElement>('[data-row]'));
      swap();
      putBack();
      held = firstLeft(holds);
      if (held && went) lightUp();
      arrived = { ...was, focus: firstLeft(trail)?.el ?? held?.el ?? null };
    };
  });

  // The router has just gone to the top of the page, and nothing has been drawn since.
  document.addEventListener('astro:after-swap', () => {
    if (!arrived) return;
    const { focus, wasAtTop, wasWatching } = arrived;
    arrived = null;
    if (held) {
      // Someone at the top of the page stays at its top, as long as what they pressed is still in sight.
      if (wasAtTop && isOnScreen(held.el)) held.top = topOf(held.el);
      place();
      if (wasWatching && !isOnScreen(held.el)) {
        held.el.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        held.top = topOf(held.el);
      }
    }
    const wrong = showMessage();
    if (wrong) held = { el: wrong, top: topOf(wrong) };
    // A message that has come to the person takes up room at the top of the page.
    else place();
    // Someone who is typing is in their box again already, and the nav keeps its focus from page to page.
    const active = document.activeElement;
    const isFree = !active || active === document.body;
    if (wrong && (isFree || wrong.closest('form')?.contains(active))) giveFocus(wrong);
    else if (focus && isFree) giveFocus(focus);
    placedAt = scrollY;
  });
}

/**
 * Called once the page's own scripts have run. They bring out buttons that do nothing without them, which moves what is below, so the page
 * is put in its place once more, unless the person has scrolled since or is at its top.
 */
export function settlePlace(): void {
  if (scrollY > 0 && Math.abs(scrollY - placedAt) < 1) place();
  held = null;
}
