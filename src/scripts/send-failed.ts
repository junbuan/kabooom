import { MAY_NOT_HAVE_GONE } from '../lib/messages';

/**
 * A form that can't be sent, most often because the signal has gone. The page router's own answer to that is to open the form's
 * address afresh, and with it goes everything that was typed. Here the page stays as it is, says so, and the form can be sent again.
 * A link that can't be opened is still left to the router: the browser then opens it, and shows the offline page (public/sw.js).
 */

/** Told to the page when a change that had started won't happen after all, so that whatever started with it is put back. */
export const CALLED_OFF = 'kabooom:called-off';

/** The router's event as a change starts: a form's fields, if one is being sent, and the function that gets the next page. */
interface PreparationEvent extends Event {
  formData?: FormData;
  sourceElement?: Element;
  signal: AbortSignal;
  loader: () => Promise<void>;
}

/** Says so at the top of the screen, wherever the page is scrolled to, until it is closed or something else is sent or opened. */
function say(doc: Document): void {
  const box = doc.createElement('div');
  box.className = 'notice notice-error send-failed';
  box.dataset.sendFailed = '';
  const words = doc.createElement('p');
  words.className = 'notice-text';
  words.setAttribute('role', 'alert');
  words.textContent = MAY_NOT_HAVE_GONE;
  const close = doc.createElement('button');
  close.type = 'button';
  close.className = 'link-btn';
  close.textContent = 'Close';
  close.addEventListener('click', () => box.remove());
  box.append(words, close);
  doc.body.append(box);
}

/** Watches every change of page. Safe to call more than once: it installs itself once. */
export function initSendFailed(doc: Document = document): void {
  if (doc.documentElement.dataset.sendFailedReady !== undefined) return;
  doc.documentElement.dataset.sendFailedReady = '';
  doc.addEventListener('astro:before-preparation', event => {
    doc.querySelector('[data-send-failed]')?.remove();
    const change = event as PreparationEvent;
    if (!change.formData) return;
    const load = change.loader;
    change.loader = async () => {
      await load();
      // The loader cancels the event when no page came back. One that another tap overtook is cancelled too, and is not ours.
      if (!change.defaultPrevented || change.signal.aborted) return;
      say(doc);
      doc.dispatchEvent(new Event(CALLED_OFF));
      // The button was disabled while the form was being sent, which takes the keyboard off it.
      if (doc.activeElement === doc.body && change.sourceElement instanceof HTMLElement) change.sourceElement.focus({ preventScroll: true });
      // Once this ends, the router opens the address afresh: so it never does. The next change starts one of its own.
      await new Promise(() => {});
    };
  });
}
