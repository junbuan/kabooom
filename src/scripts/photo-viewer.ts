/**
 * The photo viewer: a link with `data-photo-viewer="<id>"` opens the `<dialog>` with that id over the page, instead of taking the person
 * off it to the bare picture (components/PhotoViewer.astro draws the dialog). Without scripts the link is still a link to the picture,
 * and a click meant to open it somewhere else (a new tab, a new window) is left to the browser.
 */

export const LOADING = 'Loading the photo…';
export const FAILED = "Couldn't load the photo. Close this and try again.";

/** What opens each viewer: made once per dialog, however many links point at it and however often the page's scripts run. */
const openers = new WeakMap<HTMLDialogElement, () => void>();

function openerFor(dialog: HTMLDialogElement): () => void {
  const known = openers.get(dialog);
  if (known) return known;
  const img = dialog.querySelector<HTMLImageElement>('img[data-src]');
  const note = dialog.querySelector<HTMLElement>('[data-photo-viewer-note]');
  const say = (words: string) => { if (note) note.textContent = words; };
  // The picture is asked for when the viewer is first opened, and again when the last try failed.
  let failed = false;
  if (img) {
    img.addEventListener('load', () => say(''));
    img.addEventListener('error', () => {
      failed = true;
      img.hidden = true;
      say(FAILED);
    });
  }
  dialog.querySelector('[data-photo-viewer-close]')?.addEventListener('click', () => dialog.close());
  const open = () => {
    if (dialog.open) return;
    if (img && (failed || !img.hasAttribute('src'))) {
      failed = false;
      img.hidden = false;
      say(LOADING);
      img.removeAttribute('src');
      img.setAttribute('src', img.dataset.src ?? '');
    }
    dialog.showModal();
  };
  openers.set(dialog, open);
  return open;
}

export function initPhotoViewer(root: ParentNode = document): void {
  for (const link of root.querySelectorAll<HTMLAnchorElement>('a[data-photo-viewer]')) {
    if (link.dataset.photoViewerReady !== undefined) continue;
    link.dataset.photoViewerReady = '';
    const dialog = document.getElementById(link.dataset.photoViewer ?? '');
    if (!(dialog instanceof HTMLDialogElement)) continue;
    const open = openerFor(dialog);
    link.addEventListener('click', event => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      open();
    });
  }
}
