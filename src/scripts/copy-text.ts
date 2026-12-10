/**
 * Copy buttons: a button with `data-copy-text` copies that text to the clipboard and says "Copied" for a moment. Each starts
 * hidden and appears only where the browser can copy, as the invite link's Copy link does, so nobody is offered a button that
 * does nothing. Without scripts there is nothing to tap, and the words are still on the page to select.
 */

/** How long "Copied" stays on a button. */
export const COPIED_MS = 1800;

export function initCopyText(root: ParentNode = document): void {
  if (typeof navigator === 'undefined' || typeof navigator.clipboard?.writeText !== 'function') return;
  for (const button of root.querySelectorAll<HTMLButtonElement>('button[data-copy-text]')) {
    if (button.dataset.copyReady !== undefined) continue;
    button.dataset.copyReady = '';
    button.hidden = false;
    const label = button.textContent ?? '';
    // The button's own words are its live region: a screen reader reads "Copied" when it changes.
    button.setAttribute('aria-live', 'polite');
    let timer: ReturnType<typeof setTimeout> | undefined;
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(button.dataset.copyText ?? '');
        button.textContent = 'Copied';
      } catch {
        button.textContent = 'Select it and copy';
      }
      clearTimeout(timer);
      timer = setTimeout(() => { button.textContent = label; }, COPIED_MS);
    });
  }
}
