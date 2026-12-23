import { CALLED_OFF } from './send-failed';

/**
 * A form is sent once. A double tap on Create event used to make two events (review U1): the first send now locks the
 * form, and any more are cancelled until the page has changed, the send has failed (send-failed.ts), or half a minute has gone by
 * without either. A form whose photo is still being made ready waits for it, and is then sent by itself (`holdUntil`).
 *
 * The buttons are disabled a moment after the send starts, not during it: a disabled button isn't sent with its form,
 * and many of Kabooom's forms tell their buttons apart by their name and value. Forms that only read, that the sign-in
 * page runs itself (`data-auth`), or that mean to be sent again (`data-allow-repeat`) are left alone.
 */

/**
 * How long a form stays locked while nothing at all comes back, before it can be sent again. A photo can take a good part of this to go
 * up a slow connection, and a form let go before then is tapped again, which makes a second bill.
 */
const LOCK_MS = 30_000;

const SENDING = 'sending';
const LOCKED_BY_US = 'lockedBySubmitOnce';

let installed = false;
/** What each locked form is let go by, so that a form unlocked sooner isn't let go again in the middle of its next send. */
const letGo = new WeakMap<HTMLFormElement, ReturnType<typeof setTimeout>>();
/** What each form is still making ready, such as a photo being made smaller. */
const preparing = new WeakMap<HTMLFormElement, Promise<boolean>>();

/**
 * Makes `form` wait for `ready` before it is sent: a photo that hasn't been made smaller yet is too big for the server to take.
 * Sent meanwhile, it goes by itself once `ready` is true; when `ready` is false (the photo was refused) it stays, for the person to see
 * why. The newest call counts, so picking another photo waits for that one.
 */
export function holdUntil(form: HTMLFormElement, ready: Promise<boolean>): void {
  preparing.set(form, ready);
  void ready.finally(() => { if (preparing.get(form) === ready) preparing.delete(form); });
}

function submitButtons(form: HTMLFormElement): HTMLButtonElement[] {
  return [...form.querySelectorAll<HTMLButtonElement>('button:not([type]), button[type="submit"]')];
}

function lock(form: HTMLFormElement): void {
  form.dataset[SENDING] = '1';
  // In a moment, not now: a disabled button isn't sent with its form.
  setTimeout(() => {
    if (!form.dataset[SENDING]) return;
    for (const button of submitButtons(form)) {
      if (button.disabled) continue;
      button.disabled = true;
      button.dataset[LOCKED_BY_US] = '1';
    }
  }, 0);
}

function unlock(form: HTMLFormElement): void {
  clearTimeout(letGo.get(form));
  delete form.dataset[SENDING];
  for (const button of submitButtons(form)) {
    // Only what was locked here: a button that was disabled to begin with stays so.
    if (button.dataset[LOCKED_BY_US]) {
      button.disabled = false;
      delete button.dataset[LOCKED_BY_US];
    }
  }
}

function unlockAll(): void {
  for (const form of document.querySelectorAll<HTMLFormElement>('form')) unlock(form);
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
    lock(form);
    const ready = preparing.get(form);
    if (ready) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const { submitter } = event as SubmitEvent;
      void ready.then(isReady => {
        unlock(form);
        if (isReady && form.isConnected) form.requestSubmit(submitter as HTMLButtonElement | null);
      });
      return;
    }
    letGo.set(form, setTimeout(() => unlock(form), LOCK_MS));
  }, true);

  // The send failed, and the page is still here to try again.
  document.addEventListener(CALLED_OFF, unlockAll);
  // A page the browser brings back from its memory (Back) shows its forms as they were when it was left.
  window.addEventListener('pageshow', event => { if (event.persisted) unlockAll(); });
}
