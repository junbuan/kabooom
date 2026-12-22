import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachedLine, initReceiptForm, pickPhoto } from '../../src/scripts/receipt';
import { PHOTO_REFUSED } from '../../src/lib/messages';

// The Add a bill form's photo field, as BillForm.astro renders it and receipt.ts finds it, rebuilt before each test.
let input: HTMLInputElement;
let pickBox: HTMLElement;
let camera: HTMLButtonElement;
let gallery: HTMLButtonElement;
let attachedEl: HTMLElement;
let status: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = `<form data-receipt data-event-id="e1">
    <div data-photo-pick hidden>
      <button type="button" data-pick="camera">Take a photo</button>
      <button type="button" data-pick="gallery">Choose from gallery</button>
    </div>
    <input id="field-photo" name="photo" type="file" accept="image/*">
    <p data-photo-attached aria-live="polite"></p>
    <p data-receipt-status role="status"></p>
  </form>`;
  input = document.querySelector<HTMLInputElement>('input')!;
  pickBox = document.querySelector<HTMLElement>('[data-photo-pick]')!;
  camera = document.querySelector<HTMLButtonElement>('[data-pick="camera"]')!;
  gallery = document.querySelector<HTMLButtonElement>('[data-pick="gallery"]')!;
  attachedEl = document.querySelector<HTMLElement>('[data-photo-attached]')!;
  status = document.querySelector<HTMLElement>('[data-receipt-status]')!;
});
afterEach(() => vi.unstubAllGlobals());

/** Fakes what the picker came back with. */
const choose = (files: { name: string }[]) => Object.defineProperty(input, 'files', { value: files, configurable: true });

describe('picking a receipt photo', () => {
  it('pickPhoto asks for the rear camera, or takes that request away, then opens the picker', () => {
    const open = vi.spyOn(input, 'click');
    pickPhoto(input, 'camera');
    expect(input.getAttribute('capture')).toBe('environment');
    pickPhoto(input, 'gallery');
    expect(input.hasAttribute('capture')).toBe(false);
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('attachedLine names the photo, or says nothing', () => {
    expect(attachedLine({ name: 'IMG_2041.jpg' })).toBe('Photo attached: IMG_2041.jpg');
    expect(attachedLine(null)).toBe('');
  });

  it('initReceiptForm shows the buttons in place of the plain picker, and each opens the picker its own way, once however often it runs', () => {
    initReceiptForm(); initReceiptForm();
    expect([pickBox.hidden, input.hidden]).toEqual([false, true]);
    const open = vi.spyOn(input, 'click');
    camera.click();
    expect(input.getAttribute('capture')).toBe('environment');
    gallery.click();
    expect(input.hasAttribute('capture')).toBe(false);
    expect(open).toHaveBeenCalledTimes(2);
  });

  // Review Focus 1: the picker was cancelled, so the form holds no photo any more.
  it('stops saying a photo is attached once the picker comes back empty', () => {
    initReceiptForm();
    attachedEl.textContent = 'Photo attached: old.jpg';
    choose([]);
    input.dispatchEvent(new Event('change'));
    expect(attachedEl.textContent).toBe('');
  });

  // Review Focus 1: a file the phone can't open is cleared from the form, and nothing says it is attached.
  it('says nothing is attached when the photo is refused', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('not an image')));
    initReceiptForm();
    attachedEl.textContent = 'Photo attached: old.jpg';
    choose([{ name: 'notes.txt' }]);
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(status.textContent).toBe(PHOTO_REFUSED));
    expect(attachedEl.textContent).toBe('');
  });
});

describe('when the receipt is not read', () => {
  /** A photo the phone can open and make smaller, as far as the script can tell. */
  const aPhoto = () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 800, height: 600, close: () => {} }));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillRect: () => {}, drawImage: () => {} } as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(done => done(new Blob(['jpeg'], { type: 'image/jpeg' })));
    document.querySelector('form')!.dataset.scanUrl = '/api/receipts/scan';
    initReceiptForm();
    choose([{ name: 'IMG_2041.heic' }]);
    input.dispatchEvent(new Event('change'));
  };
  afterEach(() => { vi.restoreAllMocks(); });

  it('says to type the total when the photo could not be read', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ unreadable: true })));
    aPhoto();
    await vi.waitFor(() => expect(status.textContent).toBe("Couldn't read this receipt — type the total."));
  });

  it('says why when there have been too many in a few minutes, which another photo would not help', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ error: 'limit' }, { status: 429 })));
    aPhoto();
    await vi.waitFor(() => expect(status.textContent).toBe("That's a lot of receipts in a few minutes. Type the total, or try again in 10 minutes."));
  });
});
