import { CALLED_OFF } from './send-failed';

/**
 * A thin bar across the top while a page change is on its way. Kabooom's free database sleeps when nobody has used it for a while,
 * and the first page after a quiet spell can take a second or two; without a sign that something is happening, a tap looks like a
 * tap that did nothing. The bar waits a moment before it shows, so a quick change never flashes it, and it fills as the new page
 * arrives. It lives on the root element, which a page change keeps.
 */

/** How long a page change takes before the bar shows. */
export const SHOW_AFTER_MS = 200;
/** How long the finished bar takes to fade, before it is put away. */
export const FADE_MS = 300;

export function initProgress(doc: Document = document): void {
  if (doc.documentElement.dataset.progressReady !== undefined) return;
  doc.documentElement.dataset.progressReady = '';
  let bar: HTMLElement | null = null;
  let waiting: ReturnType<typeof setTimeout> | undefined;
  let putAway: ReturnType<typeof setTimeout> | undefined;

  const barElement = (): HTMLElement => {
    if (!bar) {
      bar = doc.createElement('div');
      bar.className = 'nav-progress';
      bar.setAttribute('aria-hidden', 'true');
      doc.documentElement.append(bar);
    }
    return bar;
  };

  doc.addEventListener('astro:before-preparation', () => {
    clearTimeout(waiting);
    clearTimeout(putAway);
    waiting = setTimeout(() => {
      const element = barElement();
      element.classList.remove('done');
      // A frame later, so the bar starts from nothing each time.
      element.classList.add('active');
    }, SHOW_AFTER_MS);
  });

  const arrived = () => {
    clearTimeout(waiting);
    if (!bar?.classList.contains('active')) return;
    bar.classList.add('done');
    putAway = setTimeout(() => bar?.classList.remove('active', 'done'), FADE_MS);
  };
  doc.addEventListener('astro:after-swap', arrived);
  doc.addEventListener('astro:page-load', arrived);
  // Nothing arrived, so the bar goes without filling.
  doc.addEventListener(CALLED_OFF, () => {
    clearTimeout(waiting);
    bar?.classList.remove('active', 'done');
  });
}
