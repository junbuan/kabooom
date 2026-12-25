import { isShowing } from './carry-over';

/**
 * Makes sure that what a page has to say is seen. A page that comes back after a button press stays where it was (keep-place.ts), and its
 * message is often up at its top, out of sight. The message then comes to the person, in a bar that follows the screen, and stays until it
 * is closed or something else is sent or opened. Only a field that has to be put right brings the page to it instead: that is where the
 * person goes next.
 */

const BAR = '[data-message-bar]';
/** The bar that follows the screen on a bill, saying what to do next. */
const FOLLOWS = '[data-place="screen"]';
const MESSAGE = '.notice[role], .auth-error[role]';
const PROBLEM = '[aria-invalid="true"], .field-error';
/** The room between what floats over the page, as in pages.css. */
const GAP = 8;

/** The part of the screen that nothing floats over: from under the nav and any bar that follows the screen, to above a phone's nav. */
export function screenBand(): { top: number; bottom: number } {
  const root = getComputedStyle(document.documentElement);
  const size = (name: string) => parseFloat(root.getPropertyValue(name)) || 0;
  const bars = [...document.querySelectorAll(`${FOLLOWS}, ${BAR}`)].map(bar => bar.getBoundingClientRect().bottom);
  return { top: Math.max(size('--nav-clear'), ...bars), bottom: innerHeight - size('scroll-padding-bottom') };
}

function isInFull(el: Element): boolean {
  const { top, bottom } = screenBand();
  const box = el.getBoundingClientRect();
  return box.top >= top && box.bottom <= bottom;
}

/** Moves `message` into a bar at the top of `main`, under the bar that is there already, with a Close button beside it. */
function raise(message: HTMLElement, main: HTMLElement): void {
  const bar = document.createElement('div');
  bar.className = 'message-bar';
  bar.dataset.messageBar = '';
  // The wash to wear is the message's own. A line of red words that isn't in a notice is always a refusal.
  bar.dataset.kind = [...message.classList].find(name => name.startsWith('notice-'))?.slice('notice-'.length) ?? 'error';
  const above = main.querySelector<HTMLElement>(FOLLOWS);
  if (above) {
    above.after(bar);
    const follow = () => bar.style.setProperty('--under', `${above.offsetHeight + GAP}px`);
    follow();
    // Turning the phone rewraps the bar above.
    new ResizeObserver(follow).observe(above);
  } else {
    (main.querySelector('.page-body') ?? main).prepend(bar);
  }
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'link-btn';
  close.textContent = 'Close';
  close.addEventListener('click', putAwayMessage);
  // The message itself, not a copy, so it is read out and found once.
  bar.append(message, close);
}

/**
 * Shows what the page has to say, if it would be out of sight. Gives back the box that has to be put right when there is one, for the
 * keyboard to go to.
 */
export function showMessage(): HTMLElement | null {
  const main = document.querySelector('main');
  if (!main) return null;
  // Forms keep an empty line ready for what might be wrong, and an empty line says nothing.
  const says = (el: HTMLElement) => el.matches('[aria-invalid]') || el.textContent?.trim() !== '';
  const first = (what: string) => [...main.querySelectorAll<HTMLElement>(what)].find(el => says(el) && isShowing(el));
  const problem = first(PROBLEM);
  if (problem) {
    const field = problem.closest<HTMLElement>('.field') ?? problem;
    if (!isInFull(field)) field.scrollIntoView({ block: 'center', behavior: 'instant' });
    return problem.matches('[aria-invalid]') ? problem : field.querySelector<HTMLElement>('input:not([type="hidden"]), textarea, select');
  }
  const message = first(MESSAGE);
  if (message && !isInFull(message)) raise(message, main);
  return null;
}

/** Takes the bar away. It took up room at the top of the page, so what the person is looking at is kept where it is. */
export function putAwayMessage(): void {
  const bar = document.querySelector(BAR);
  if (!bar) return;
  const next = bar.nextElementSibling;
  const before = next?.getBoundingClientRect().top ?? 0;
  bar.remove();
  if (next) scrollBy({ top: next.getBoundingClientRect().top - before, behavior: 'instant' });
}
