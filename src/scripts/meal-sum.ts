import { formatMinor, parseMinorSum } from '../lib/currency';

/**
 * The meal box adds up (quick wins): "18.90 + 6.50 + 3". The server reads the sum (`parseMinorSum`); this is only help while
 * typing. A phone's number keypad has no "+" (the iPhone's has only digits and a point), so a + key beside the box types one and
 * keeps the box focused, so the keypad stays open; and a line under the box says what the sum comes to.
 *
 * Markup (src/pages/events/[id]/bills/[billId]/index.astro):
 *   <div data-meal-sum data-currency="MYR" data-sum-line="id-of-the-line"><input …><button type="button" data-add-amount hidden>+</button></div>
 * The key is hidden until this runs: without a script it could do nothing (a full keyboard can still type "+").
 */

/** What the line under the box says: "= RM 28.40" while it holds a sum, '' for one amount or a sum not finished yet. */
export function sumLine(value: string, currency: string): string {
  if (!value.includes('+')) return '';
  const minor = parseMinorSum(value, currency);
  return minor === null ? '' : `= ${formatMinor(minor, currency)}`;
}

/** The box after the + key: " + " at the end, ready for the next amount; unchanged when empty or already waiting for one. */
export function withPlus(value: string): string {
  const text = value.trimEnd();
  if (text === '' || text.endsWith('+')) return value;
  return `${text} + `;
}

const wired = new WeakSet<Element>();

/** Sets up every meal box on the page. Safe to call after every navigation. */
export function initMealSums(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-meal-sum]').forEach(box => {
    if (wired.has(box)) return;
    const input = box.querySelector<HTMLInputElement>('input');
    const key = box.querySelector<HTMLButtonElement>('[data-add-amount]');
    if (!input || !key) return;
    wired.add(box);
    const currency = box.dataset.currency ?? 'MYR';
    const line = box.dataset.sumLine ? document.getElementById(box.dataset.sumLine) : null;
    const update = () => {
      if (line) line.textContent = sumLine(input.value, currency);
    };

    // Pressing the key would move the focus to it, closing a phone's keypad: keep it in the box.
    key.addEventListener('mousedown', event => event.preventDefault());
    key.addEventListener('click', () => {
      input.value = withPlus(input.value);
      input.focus();
      const end = input.value.length;
      input.setSelectionRange(end, end);
      update();
    });
    input.addEventListener('input', update);
    key.hidden = false;
    // A box that comes back filled in (after a refusal, or a meal saved as a sum) says its sum straight away.
    update();
  });
}
