import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FAILED, initPhotoViewer, LOADING } from '../../src/scripts/photo-viewer';

const PHOTO = '/events/e1/bills/b1/photo';

// The trigger link, then the markup PhotoViewer.astro renders, as the bill page holds them. happy-dom fires `error` on an image by
// itself a moment after its address is set, so every test here asserts synchronously and fires `load` and `error` itself.
let open: HTMLAnchorElement;
let dialog: HTMLDialogElement;
let img: HTMLImageElement;
let note: HTMLElement;
let closeButton: HTMLButtonElement;
beforeEach(() => {
  document.body.innerHTML = `
    <a id="open" href="${PHOTO}" data-astro-reload data-photo-viewer="viewer">Receipt photo</a>
    <dialog id="viewer" class="photo-viewer" aria-label="Receipt photo">
      <button type="button" data-photo-viewer-close aria-label="Close receipt photo">x</button>
      <div class="photo-viewer-scroll" tabindex="0"><p data-photo-viewer-note aria-live="polite"></p><img data-src="${PHOTO}" alt="Receipt"></div>
    </dialog>`;
  open = document.querySelector<HTMLAnchorElement>('#open')!;
  dialog = document.querySelector<HTMLDialogElement>('dialog')!;
  img = document.querySelector<HTMLImageElement>('img')!;
  note = document.querySelector<HTMLElement>('[data-photo-viewer-note]')!;
  closeButton = document.querySelector<HTMLButtonElement>('[data-photo-viewer-close]')!;
});

function click(target: Element, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init });
  target.dispatchEvent(event);
  return event;
}

describe('the photo viewer', () => {
  it('opens over the page on a plain click, without following the link', () => {
    initPhotoViewer();
    expect(click(open).defaultPrevented).toBe(true);
    expect(dialog.open).toBe(true);
  });

  // Review Focus 5
  const modified: [string, MouseEventInit][] = [['ctrl', { ctrlKey: true }], ['cmd', { metaKey: true }], ['shift', { shiftKey: true }], ['alt', { altKey: true }], ['middle-button', { button: 1 }]];
  it.each(modified)('leaves a %s click to the browser, which opens the bare photo in a new tab', (_name, init) => {
    initPhotoViewer();
    expect(click(open, init).defaultPrevented).toBe(false);
    expect(dialog.open).toBe(false);
  });

  // Review Focus 5
  it('is set up once however often it runs: the page-load hook runs on every page change', () => {
    const show = vi.spyOn(dialog, 'showModal');
    initPhotoViewer(); initPhotoViewer();
    click(open);
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('leaves the link alone when the dialog it names is not on the page', () => {
    dialog.remove();
    initPhotoViewer();
    expect(click(open).defaultPrevented).toBe(false);
  });

  it('asks for the photo on first open only, saying it is loading until it arrives', () => {
    initPhotoViewer();
    expect(img.getAttribute('src')).toBeNull();
    click(open);
    expect([img.getAttribute('src'), note.textContent]).toEqual([PHOTO, LOADING]);
    img.dispatchEvent(new Event('load'));
    expect(note.textContent).toBe('');
    dialog.close(); click(open);
    expect(note.textContent).toBe('');
  });

  // Review Focus 4
  it('says when the photo cannot be loaded, and tries again the next time it is opened', () => {
    initPhotoViewer();
    click(open);
    img.dispatchEvent(new Event('error'));
    expect(note.textContent).toBe(FAILED);
    dialog.close(); click(open);
    expect([img.getAttribute('src'), note.textContent]).toEqual([PHOTO, LOADING]);
  });

  it('closes with the X', () => {
    initPhotoViewer(); click(open); click(closeButton);
    expect(dialog.open).toBe(false);
  });
});
