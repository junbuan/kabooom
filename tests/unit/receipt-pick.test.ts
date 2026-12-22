import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachedLine, initPhotoShrink, initReceiptForm, pickPhoto, shrinkPhoto } from '../../src/scripts/receipt';
import { initSubmitOnce } from '../../src/scripts/submit-once';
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

/**
 * A photo the phone can open, whose JPEG the browser makes when `make` is called. Browsers make one in their own time: Chrome waits until
 * the page is idle, and on a busy one that took 6.7 seconds.
 */
function slowPhone() {
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 800, height: 600, close: () => {} }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillRect: () => {}, drawImage: () => {} } as never);
  const waiting: ((blob: Blob | null) => void)[] = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(done => { waiting.push(done); });
  return { make: (text = 'in its own time') => waiting.shift()!(new Blob([text], { type: 'image/jpeg' })), asked: () => waiting.length };
}

describe('making the photo smaller', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  const jpeg = (text: string) => `data:image/jpeg;base64,${btoa(text)}`;
  const read = async (file: File) => new TextDecoder().decode(await file.arrayBuffer());

  it('makes the JPEG at once when the browser has not in half a second', async () => {
    const phone = slowPhone();
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(jpeg('at once'));
    const photo = shrinkPhoto(new File(['original'], 'IMG_2041.heic'));
    await vi.advanceTimersByTimeAsync(499);
    expect(HTMLCanvasElement.prototype.toDataURL).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    const file = await photo;
    expect([file.name, file.type, await read(file)]).toEqual(['IMG_2041.jpg', 'image/jpeg', 'at once']);
    // The browser's own, when it does come, changes nothing.
    phone.make();
  });

  it("uses the browser's own when it comes in time, which is nearly always, and then makes no other", async () => {
    const phone = slowPhone();
    const atOnce = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(jpeg('at once'));
    const photo = shrinkPhoto(new File(['original'], 'IMG_2041.heic'));
    await vi.advanceTimersByTimeAsync(40);
    phone.make();
    expect(await read(await photo)).toBe('in its own time');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(atOnce).not.toHaveBeenCalled();
  });

  // A browser that can't make one at once: it answers with a PNG or nothing, or throws.
  it.each([['data:,'], ['data:image/png;base64,AAAA']])('waits for the browser when at once gives %s', async answer => {
    const phone = slowPhone();
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(answer);
    const photo = shrinkPhoto(new File(['original'], 'IMG_2041.heic'));
    await vi.advanceTimersByTimeAsync(2_000);
    phone.make();
    expect(await read(await photo)).toBe('in its own time');
  });
  it('waits for the browser when at once is refused', async () => {
    const phone = slowPhone();
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => { throw new Error('refused'); });
    const photo = shrinkPhoto(new File(['original'], 'IMG_2041.heic'));
    await vi.advanceTimersByTimeAsync(2_000);
    phone.make();
    expect(await read(await photo)).toBe('in its own time');
  });
});

describe('while the photo is being made smaller', () => {
  const sent = vi.fn((event: Event) => event.preventDefault());
  beforeEach(() => {
    initSubmitOnce();
    sent.mockClear();
    document.addEventListener('submit', sent);
  });
  afterEach(() => { document.removeEventListener('submit', sent); vi.restoreAllMocks(); });

  it('the bill form says so, and a Save tapped meanwhile waits for it', async () => {
    const phone = slowPhone();
    const form = document.querySelector('form')!;
    form.method = 'post';
    initReceiptForm();
    choose([{ name: 'IMG_2041.heic' }]);
    input.dispatchEvent(new Event('change'));
    expect(status.textContent).toBe('Preparing the photo…');
    await vi.waitFor(() => expect(phone.asked()).toBe(1));
    form.requestSubmit();
    expect(sent).not.toHaveBeenCalled();
    phone.make();
    await vi.waitFor(() => expect(sent).toHaveBeenCalledOnce());
    expect(attachedEl.textContent).toBe('Photo attached: IMG_2041.jpg');
    // This form has nowhere to read a receipt, so the line is empty again.
    expect(status.textContent).toBe('');
  });

  it('the bill form does not send a photo that turns out to be no photo, and says why', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('not an image')));
    const form = document.querySelector('form')!;
    form.method = 'post';
    initReceiptForm();
    choose([{ name: 'notes.txt' }]);
    input.dispatchEvent(new Event('change'));
    form.requestSubmit();
    await vi.waitFor(() => expect(status.textContent).toBe(PHOTO_REFUSED));
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(sent).not.toHaveBeenCalled();
  });

  // The payment QR code on the Account page, and the transfer slip on a bill.
  it('so does any other form with a picture in it', async () => {
    document.body.innerHTML = '<form method="post"><div class="field"><input type="file" name="slip" data-shrink-photo><p class="field-error"></p></div><button>Send</button></form>';
    input = document.querySelector('input')!;
    const phone = slowPhone();
    initPhotoShrink();
    choose([{ name: 'slip.png' }]);
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(phone.asked()).toBe(1));
    document.querySelector('form')!.requestSubmit();
    expect(sent).not.toHaveBeenCalled();
    phone.make();
    await vi.waitFor(() => expect(sent).toHaveBeenCalledOnce());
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
