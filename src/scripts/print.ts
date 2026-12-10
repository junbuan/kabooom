/**
 * "Print or save as PDF": a button with `data-print` opens the browser's print dialog, where a page's print layout (see
 * styles/print.css) does the rest. It starts hidden and appears only when there is a script to do it, so nobody is offered a
 * button that does nothing; the browser's own Print works either way.
 */
export function initPrint(root: ParentNode = document): void {
  for (const button of root.querySelectorAll<HTMLButtonElement>('button[data-print]')) {
    if (button.dataset.printReady !== undefined) continue;
    button.dataset.printReady = '';
    button.hidden = false;
    button.addEventListener('click', () => window.print());
  }
}
