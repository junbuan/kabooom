import { formatAmount, parseAmount } from '../lib/money';

/**
 * The Add a bill form's receipt photo (spec §8.1). The photo is shrunk on the phone before anything is
 * sent, then read by the server, which fills in Total and What it was for the person to check.
 */

const MAX_SIDE = 1600;
const MAX_BYTES = 1024 * 1024;
const NOT_A_PHOTO = "That photo can't be used. Try another.";
const UNREADABLE = "Couldn't read this receipt — type the total.";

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
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', tenths / 10));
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

interface ScanAnswer {
  total?: string;
  merchant?: string | null;
}

/** Wires up every `form[data-receipt]` under `root`. Safe to call on each page load. */
export function initReceiptForm(root: ParentNode = document): void {
  root.querySelectorAll<HTMLFormElement>('form[data-receipt]').forEach(form => {
    if (form.dataset.receiptReady) return;
    form.dataset.receiptReady = '';
    const input = form.querySelector<HTMLInputElement>('input[type="file"][name="photo"]');
    const status = form.querySelector<HTMLElement>('[data-receipt-status]');
    const total = form.querySelector<HTMLInputElement>('input[name="total"]');
    const description = form.querySelector<HTMLInputElement>('input[name="description"]');
    if (!input || !status) return;
    // The shop name we filled in, so a later photo may replace it but never something the person typed.
    let filledDescription: string | null = null;
    // Only the newest photo's answer counts when photos are picked quickly one after another.
    let latest = 0;

    input.addEventListener('change', async () => {
      const run = ++latest;
      const original = input.files?.[0];
      status.textContent = '';
      if (!original) return;
      let photo: File;
      try {
        photo = await shrinkPhoto(original);
      } catch {
        if (run !== latest) return;
        input.value = '';
        status.textContent = NOT_A_PHOTO;
        return;
      }
      if (run !== latest) return;
      replaceFile(input, photo);

      const scanUrl = form.dataset.scanUrl;
      if (!scanUrl) return;
      status.textContent = 'Reading the receipt…';
      try {
        const body = new FormData();
        body.append('eventId', form.dataset.eventId ?? '');
        body.append('photo', photo);
        const response = await fetch(scanUrl, { method: 'POST', body, credentials: 'same-origin' });
        const answer: ScanAnswer | null = response.ok ? await response.json() : null;
        if (run !== latest) return;
        const sen = answer?.total ? parseAmount(answer.total) : null;
        if (sen === null || !answer?.total) {
          status.textContent = UNREADABLE;
          return;
        }
        if (total) total.value = answer.total;
        const merchant = answer.merchant?.trim() || null;
        if (description && merchant && (description.value.trim() === '' || description.value === filledDescription)) {
          description.value = merchant;
          filledDescription = merchant;
        }
        status.textContent = merchant
          ? `Read ${formatAmount(sen)} at ${merchant}. Check it before saving.`
          : `Read ${formatAmount(sen)}. Check it before saving.`;
      } catch {
        if (run === latest) status.textContent = UNREADABLE;
      }
    });
  });
}
