/**
 * A form is sent once. A double tap on Create event used to make two events (review U1): the first send now locks the
 * form, and any more are cancelled until the page has changed or ten seconds have gone by without an answer.
 *
 * The buttons are disabled a moment after the send starts, not during it: a disabled button isn't sent with its form,
 * and many of Kabooom's forms tell their buttons apart by their name and value. Forms that only read, that the sign-in
 * page runs itself (`data-auth`), or that mean to be sent again (`data-allow-repeat`) are left alone.
 */

/** How long a form stays locked when nothing comes back (a lost connection), before it can be sent again. */
const LOCK_MS = 10_000;

const SENDING = 'sending';
const LOCKED_BY_US = 'lockedBySubmitOnce';

let installed = false;

function submitButtons(form: HTMLFormElement): HTMLButtonElement[] {
  return [...form.querySelectorAll<HTMLButtonElement>('button:not([type]), button[type="submit"]')];
}

function unlock(form: HTMLFormElement): void {
  delete form.dataset[SENDING];
  for (const button of submitButtons(form)) {
    // Only what was locked here: a button that was disabled to begin with stays so.
    if (button.dataset[LOCKED_BY_US]) {
      button.disabled = false;
      delete button.dataset[LOCKED_BY_US];
    }
  }
}

function guarded(form: HTMLFormElement): boolean {
  if ((form.getAttribute('method') ?? 'get').toLowerCase() !== 'post') return false;
  return !form.hasAttribute('data-auth') && !form.hasAttribute('data-allow-repeat');
}

/** Sets up the guard for every form on every page. Safe to call on each page load: it installs itself once. */
export function initSubmitOnce(): void {
  if (installed) return;
  installed = true;

  // The capture phase, so this runs before the page router's own handler, which only takes a send that nobody cancelled.
  document.addEventListener('submit', event => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !guarded(form)) return;
    if (form.dataset[SENDING]) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    form.dataset[SENDING] = '1';
    setTimeout(() => {
      for (const button of submitButtons(form)) {
        if (button.disabled) continue;
        button.disabled = true;
        button.dataset[LOCKED_BY_US] = '1';
      }
    }, 0);
    setTimeout(() => unlock(form), LOCK_MS);
  }, true);

  // A page the browser brings back from its memory (Back) shows its forms as they were when it was left.
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    for (const form of document.querySelectorAll<HTMLFormElement>('form')) unlock(form);
  });
}
