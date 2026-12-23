import { formatMinor, isSupportedCurrency, parseMinor } from '../lib/currency';
import { PHOTO_REFUSED } from '../lib/messages';
import { holdUntil } from './submit-once';

/**
 * The Add a bill form's receipt photo (spec §8.1). The photo is shrunk on the phone before anything is
 * sent, then read by the server, which fills in Total, its currency and What it was for the person to check.
 * A receipt in a currency Kabooom can't convert fills in nothing, and says so (currencies spec §6.7).
 */

const MAX_SIDE = 1600;
const MAX_BYTES = 1024 * 1024;
/** How long the browser gets to make the smaller photo in its own time, before it is made at once. */
const PATIENCE_MS = 500;
const PREPARING = 'Preparing the photo…';
const UNREADABLE = "Couldn't read this receipt — type the total.";
const TOO_MANY = "That's a lot of receipts in a few minutes. Type the total, or try again in 10 minutes.";

/**
 * What is on the canvas as a JPEG, or null when the browser can't make one. Browsers make one in their own time: Chrome waits until the
 * page is idle, and on a busy one that took 6.7 seconds. One that hasn't come in half a second is made at once instead, which holds the
 * page up for no longer than the making takes.
 */
function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise(resolve => {
    const hurry = setTimeout(() => {
      try {
        const [kind, data] = canvas.toDataURL('image/jpeg', quality).split(',');
        // A browser that can't answers with a PNG, or with nothing.
        if (kind !== 'data:image/jpeg;base64' || !data) return;
        resolve(new Blob([Uint8Array.from(atob(data), character => character.charCodeAt(0))], { type: 'image/jpeg' }));
      } catch {
        // The one it makes in its own time is still to come.
      }
    }, PATIENCE_MS);
    canvas.toBlob(blob => {
      clearTimeout(hurry);
      resolve(blob);
    }, 'image/jpeg', quality);
  });
}

/** A JPEG of the photo whose longest side is at most 1,600 px and that is under 1 MiB. Throws if it can't be opened. */
export async function shrinkPhoto(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No canvas');
    // A see-through PNG would otherwise turn black as a JPEG.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const name = file.name.replace(/\.[^.]*$/, '') + '.jpg';
    for (let tenths = 8; ; tenths--) {
      const blob = await toJpeg(canvas, tenths / 10);
      if (!blob) throw new Error('Could not make a JPEG');
      // Quality steps down by 0.1 until it fits; a 1,600 px receipt fits long before the floor.
      if (blob.size < MAX_BYTES || tenths <= 2) return new File([blob], name, { type: 'image/jpeg' });
    }
  } finally {
    bitmap.close();
  }
}

/** Puts a file into a file input, so the form uploads it. Older browsers can't, and keep the original. */
function replaceFile(input: HTMLInputElement, file: File): void {
  try {
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
  } catch {
    // The server checks the original's size and type instead.
  }
}

/** Which way the photo picker is opened: the phone's camera app, or its photo library. */
export type PickMode = 'camera' | 'gallery';

/**
 * Opens the form's photo picker the way a button asked for. `capture` is the browser's hint to go straight to the camera, the rear lens;
 * taking it away again gives the photo library. A laptop ignores the hint and shows its usual file dialog.
 */
export function pickPhoto(input: HTMLInputElement, mode: PickMode): void {
  if (mode === 'camera') input.setAttribute('capture', 'environment');
  else input.removeAttribute('capture');
  input.click();
}

/** What is said under the buttons about the photo in the form: "Photo attached: IMG_2041.jpg", or nothing while there is none. */
export function attachedLine(file: { name: string } | null): string {
  return file ? `Photo attached: ${file.name}` : '';
}

/** What the scan route answers (see `ScanAnswer` in lib/receipts/answer.ts); every part is optional here, because a reply can't be trusted. */
interface ScanAnswer {
  total?: string;
  currency?: string;
  merchant?: string | null;
  /** The service charge and tax the receipt lists, as the boxes take them; absent when it lists none. */
  service?: string;
  tax?: string;
  unsupportedCurrency?: string;
}

/** Wires up every `form[data-receipt]` under `root`. Safe to call on each page load. */
export function initReceiptForm(root: ParentNode = document): void {
  root.querySelectorAll<HTMLFormElement>('form[data-receipt]').forEach(form => {
    if (form.dataset.receiptReady !== undefined) return;
    form.dataset.receiptReady = '';
    const input = form.querySelector<HTMLInputElement>('input[type="file"][name="photo"]');
    const status = form.querySelector<HTMLElement>('[data-receipt-status]');
    const total = form.querySelector<HTMLInputElement>('input[name="total"]');
    // A select when the currency can be chosen; on the edit form, a hidden input holding the bill's own.
    const currency = form.querySelector<HTMLSelectElement | HTMLInputElement>('[name="currency"]');
    const description = form.querySelector<HTMLInputElement>('input[name="description"]');
    // The service charge and tax the receipt lists, in the Service charge and Tax boxes tucked under the total.
    const service = form.querySelector<HTMLInputElement>('input[name="service"]');
    const tax = form.querySelector<HTMLInputElement>('input[name="tax"]');
    const extras = form.querySelector<HTMLDetailsElement>('details[data-extras]');
    if (!input || !status) return;
    // Where scripts run, two buttons take the plain picker's place: one opens the camera, one the photo library (BillForm.astro, pages.css).
    const pick = form.querySelector<HTMLElement>('[data-photo-pick]');
    const attached = form.querySelector<HTMLElement>('[data-photo-attached]');
    if (pick) {
      pick.hidden = false;
      input.hidden = true;
      for (const button of pick.querySelectorAll<HTMLButtonElement>('button[data-pick]')) {
        button.addEventListener('click', () => pickPhoto(input, button.dataset.pick === 'camera' ? 'camera' : 'gallery'));
      }
    }
    // The shop name, the total, the service charge and the tax we filled in, so a later photo may replace them but never something the person typed.
    let filledDescription: string | null = null;
    let filledTotal: string | null = null;
    const filledExtra = new Map<HTMLInputElement, string>();
    // Only the newest photo's answer counts when photos are picked quickly one after another.
    let latest = 0;

    input.addEventListener('change', async () => {
      const run = ++latest;
      const original = input.files?.[0];
      status.textContent = '';
      // Nothing is attached until this photo is ready: a picker that came back empty, or a photo that is refused, leaves it so.
      if (attached) attached.textContent = '';
      if (!original) return;
      status.textContent = PREPARING;
      const ready = shrinkPhoto(original).then(smaller => {
        if (run === latest) replaceFile(input, smaller);
        return smaller;
      });
      // A Save tapped before then waits for it: the photo as the phone took it is too big to send.
      holdUntil(form, ready.then(() => true, () => run !== latest));
      let photo: File;
      try {
        photo = await ready;
      } catch {
        if (run !== latest) return;
        input.value = '';
        status.textContent = PHOTO_REFUSED;
        return;
      }
      if (run !== latest) return;
      if (attached) attached.textContent = attachedLine(photo);

      const scanUrl = form.dataset.scanUrl;
      status.textContent = scanUrl ? 'Reading the receipt…' : '';
      if (!scanUrl) return;
      try {
        const body = new FormData();
        body.append('eventId', form.dataset.eventId ?? '');
        body.append('photo', photo);
        const response = await fetch(scanUrl, { method: 'POST', body, credentials: 'same-origin' });
        const answer: ScanAnswer | null = response.ok ? await response.json() : null;
        if (run !== latest) return;
        // Another photo wouldn't help: what is too many is how often, not what is in it.
        if (response.status === 429) {
          status.textContent = TOO_MANY;
          return;
        }
        const fixed = currency && !(currency instanceof HTMLSelectElement) ? currency.value : null;
        const unsupported = answer?.unsupportedCurrency;
        if (typeof unsupported === 'string' && unsupported !== '') {
          status.textContent = fixed
            ? `This receipt is in ${unsupported}, but this bill is in ${fixed}. Type the total in ${fixed}.`
            : `This receipt is in ${unsupported}, which Kabooom can't convert yet. Type the total in ringgit.`;
          return;
        }
        const code = answer?.currency ?? '';
        const minor = answer?.total && isSupportedCurrency(code) ? parseMinor(answer.total, code) : null;
        if (minor === null || !answer?.total) {
          status.textContent = UNREADABLE;
          return;
        }
        if (fixed !== null && fixed !== code) {
          status.textContent = `This receipt is in ${code}, but this bill is in ${fixed}. Type the total in ${fixed}.`;
          return;
        }
        if (currency instanceof HTMLSelectElement && !Array.from(currency.options).some(option => option.value === code)) {
          status.textContent = `This receipt is in ${code}, which Kabooom can't convert yet. Type the total in ringgit.`;
          return;
        }
        const readTotal = answer.total;
        // What the receipt lists beside the food, as amounts in the receipt's own currency (a bad one is just not shown).
        const listed = (text: string | undefined) => (text && parseMinor(text, code) !== null ? text : undefined);
        const readService = listed(answer.service);
        const readTax = listed(answer.tax);
        // A box takes the receipt's amount while it is empty or still holds what an earlier photo put there; a photo listing none takes
        // back what an earlier one put there, and leaves what the person typed.
        const fillExtra = (box: HTMLInputElement | null, value: string | undefined) => {
          if (!box) return;
          const earlier = filledExtra.get(box);
          if (box.value.trim() !== '' && box.value !== earlier) return;
          box.value = value ?? '';
          if (value === undefined) filledExtra.delete(box);
          else filledExtra.set(box, value);
        };
        // The receipt's total and its currency go in together, as the form's own script then fills in the ringgit amount.
        const useReceipt = () => {
          if (total) {
            total.value = readTotal;
            filledTotal = readTotal;
          }
          fillExtra(service, readService);
          fillExtra(tax, readTax);
          if (extras && (readService || readTax)) extras.open = true;
          if (currency instanceof HTMLSelectElement) {
            currency.value = code;
            currency.dispatchEvent(new Event('change', { bubbles: true }));
          }
        };
        const merchant = answer.merchant?.trim() || null;
        if (description && merchant && (description.value.trim() === '' || description.value === filledDescription)) {
          description.value = merchant;
          filledDescription = merchant;
        }
        const beside = [
          readService ? `${formatMinor(parseMinor(readService, code)!, code)} service charge` : null,
          readTax ? `${formatMinor(parseMinor(readTax, code)!, code)} tax` : null,
        ].filter(Boolean);
        const read = (merchant ? `${formatMinor(minor, code)} at ${merchant}` : formatMinor(minor, code)) + (beside.length > 0 ? `, with ${beside.join(' and ')}` : '');
        const typed = total?.value.trim() ?? '';
        if (total && typed !== '' && typed !== readTotal && total.value !== filledTotal) {
          // A total the person typed is theirs: leave it (and the currency that goes with it), and offer the receipt's (review F4).
          status.textContent = `Read ${read}, but you'd typed ${typed}, so that's still there. `;
          const take = document.createElement('button');
          take.type = 'button';
          take.className = 'link-btn';
          take.textContent = "Use the receipt's total";
          take.addEventListener('click', () => {
            useReceipt();
            status.textContent = `Using ${read}. Check it before saving.`;
          });
          status.append(take);
          return;
        }
        useReceipt();
        status.textContent = `Read ${read}. Check it before saving.`;
      } catch {
        if (run === latest) status.textContent = UNREADABLE;
      }
    });
  });
}

/**
 * Shrinks a picture chosen in any `input[data-shrink-photo]` (the payment QR code on the Account page, the transfer slip on a bill) the
 * same way as a receipt, before the form uploads it. A file that can't be opened is cleared, with a message.
 */
export function initPhotoShrink(root: ParentNode = document): void {
  root.querySelectorAll<HTMLInputElement>('input[type="file"][data-shrink-photo]').forEach(input => {
    if (input.dataset.shrinkReady !== undefined) return;
    input.dataset.shrinkReady = '';
    const error = input.closest('.field')?.querySelector<HTMLElement>('.field-error') ?? null;
    let latest = 0;
    input.addEventListener('change', async () => {
      const run = ++latest;
      const original = input.files?.[0];
      if (error) error.textContent = '';
      if (!original) return;
      const ready = shrinkPhoto(original).then(smaller => { if (run === latest) replaceFile(input, smaller); });
      if (input.form) holdUntil(input.form, ready.then(() => true, () => run !== latest));
      try {
        await ready;
      } catch {
        if (run !== latest) return;
        input.value = '';
        if (error) error.textContent = PHOTO_REFUSED;
      }
    });
  });
}
