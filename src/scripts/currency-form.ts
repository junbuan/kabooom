import { convertToSen, parseMinor, plainMinor, RINGGIT } from '../lib/currency';
import { RATE_UNAVAILABLE } from '../lib/messages';

/**
 * The Add a bill form's ringgit amount (spec §6.2). Picking a currency and typing a total fills "In ringgit" from today's
 * rate; the person can change it to what their bank charged, and then it stays theirs. For ringgit the box goes away.
 * Without this script the box is plain and the server fills it in when it is left empty.
 */

interface RateAnswer { rate: number; text: string; dateText: string }

/** Today's rate for a currency, or null when Kabooom has none or can't be reached. */
async function lookUp(code: string): Promise<RateAnswer | null> {
  try {
    const response = await fetch(`/api/rates?from=${encodeURIComponent(code)}`, { credentials: 'same-origin', headers: { accept: 'application/json' } });
    if (!response.ok) return null;
    const body = await response.json() as Partial<RateAnswer> | null;
    if (!body || typeof body.rate !== 'number' || !(body.rate > 0) || typeof body.text !== 'string' || typeof body.dateText !== 'string') return null;
    return { rate: body.rate, text: body.text, dateText: body.dateText };
  } catch {
    return null;
  }
}

/** Wires up every `form[data-currency-form]` under `root` that lets the currency be chosen. Safe to call on each page load. */
export function initCurrencyForm(root: ParentNode = document): void {
  root.querySelectorAll<HTMLFormElement>('form[data-currency-form]').forEach(form => {
    if (form.dataset.currencyReady !== undefined) return;
    // On the edit form the currency is fixed (a hidden input), and the box already holds the stored amount.
    const select = form.querySelector<HTMLSelectElement>('select[name="currency"]');
    const total = form.querySelector<HTMLInputElement>('input[name="total"]');
    const field = form.querySelector<HTMLElement>('[data-ringgit-field]');
    const box = field?.querySelector<HTMLInputElement>('input[name="ringgit"]');
    const hint = field?.querySelector<HTMLElement>('[data-rate-hint]');
    if (!select || !total || !field || !box || !hint) return;
    form.dataset.currencyReady = '';
    const plainHint = hint.textContent ?? '';
    // Each currency is asked about once per page; one that couldn't be answered is asked again next time.
    const asked = new Map<string, Promise<RateAnswer | null>>();
    // Whether the amount in the box is the person's own. Starts true for a form that came back with one in it.
    let theirs = box.value.trim() !== '';
    // A form that came back with an amount can't say who wrote it: the script's own fill, or the person's. Once today's
    // rate is known, an amount that is just what the rate gives for the total is the script's, and follows the total again.
    let unsure = theirs;
    // Only the newest request counts when the currency or total changes quickly.
    let latest = 0;

    async function update(): Promise<void> {
      const code = select!.value;
      const run = ++latest;
      if (code === RINGGIT) {
        field!.hidden = true;
        box!.value = '';
        theirs = false;
        hint!.textContent = plainHint;
        return;
      }
      field!.hidden = false;
      let pending = asked.get(code);
      if (!pending) {
        pending = lookUp(code);
        asked.set(code, pending);
      }
      const rate = await pending;
      if (!rate) asked.delete(code);
      if (run !== latest) return;
      if (!rate) {
        hint!.textContent = RATE_UNAVAILABLE;
        return;
      }
      hint!.textContent = `Today's rate: ${rate.text} (European Central Bank, ${rate.dateText}). Change it to what your bank charged.`;
      const minor = parseMinor(total!.value, code);
      const sen = minor !== null && minor > 0 ? convertToSen(minor, code, rate.rate) : 0;
      const fill = sen >= 1 ? plainMinor(sen, RINGGIT) : '';
      if (unsure) {
        unsure = false;
        if (box!.value.trim() === fill) theirs = false;
      }
      if (theirs) return;
      box!.value = fill;
    }

    // The notice that the currency was carried over from an earlier bill holds only while that currency is the one chosen.
    const carried = form.querySelector<HTMLElement>('[data-carried-currency]');
    select.addEventListener('change', () => {
      if (carried) carried.hidden = select.value !== carried.dataset.carriedCurrency;
      // Another currency starts afresh: the amount typed was for the last one.
      theirs = false;
      unsure = false;
      box.value = '';
      void update();
    });
    total.addEventListener('input', () => void update());
    box.addEventListener('input', () => { theirs = box.value.trim() !== ''; unsure = false; });
    void update();
  });
}
