import { allRows, isShowing, listOf } from './carry-over';

/**
 * Shows what a button press changed. The page comes back where it was (keep-place.ts) and looks almost the same, so the row that was
 * pressed, and every other row that says something else now, is washed in amber for a moment (.lit in pages.css). A bill where one price
 * was corrected shows whose meals moved with it.
 */

/** What a row says, leaving out what is only there to be pressed and what is folded away. */
function wordsOf(row: HTMLElement): string {
  const copy = row.cloneNode(true) as HTMLElement;
  for (const part of copy.querySelectorAll('form, button, details')) part.remove();
  return copy.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

function light(row: HTMLElement): void {
  row.classList.add('lit');
  // Once is enough: left on, it would start again whenever the row was folded away and brought back.
  const done = (event: Event) => {
    if (event.target !== row) return;
    row.classList.remove('lit');
    row.removeEventListener('animationend', done);
  };
  row.addEventListener('animationend', done);
}

/**
 * Notes what every row says, just before the page is replaced, and returns what lights up the rows that changed on the page that comes.
 * `pressed` is the row the button was in: it always lights up, because someone who sends an invitation again wants to see that it went.
 */
export function takeWords(pressed: HTMLElement | null): () => void {
  const before = new Map(allRows().map(row => [row.dataset.row, wordsOf(row)]));
  const lists = new Set(allRows().map(listOf));
  const name = pressed?.dataset.row;
  return () => {
    for (const row of allRows()) {
      const was = before.get(row.dataset.row);
      // A new row in a list that was there is something added. A list that wasn't there at all is a new part of the page.
      const isChanged = was === undefined ? lists.has(listOf(row)) : was !== wordsOf(row);
      if ((isChanged || row.dataset.row === name) && isShowing(row)) light(row);
    }
  };
}
