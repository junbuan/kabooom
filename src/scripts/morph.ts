import { CALLED_OFF } from './send-failed';

/**
 * Tile → page morph. Only the element that was clicked (and where it lands) gets a
 * view-transition-name, assigned just for that navigation, so a page holding several
 * destinations (About has four blocks) never morphs more than one. Going back reverses it.
 *
 * Markup contract:
 *   data-morph-key="K"    a link that grows into a page (home tiles, cards)
 *   data-morph-dest="K"   what it grows into (list heroes, detail covers, About blocks)
 *   data-morph-title      the title that travels with it; detail pages put the key on the h1
 */
type Direction = 'forward' | 'back';

const STORE = 'morph-arrivals';

export function findOrigin(doc: Document, direction: Direction, sourceElement: Element | undefined, arrivedKey: string | null): HTMLElement | null {
  if (direction === 'forward') return sourceElement?.closest<HTMLElement>('[data-morph-key]') ?? null;
  return arrivedKey ? doc.querySelector<HTMLElement>(`[data-morph-dest="${arrivedKey}"]`) : null;
}

export function morphKeyOf(el: HTMLElement): string {
  return el.dataset.morphKey ?? el.dataset.morphDest ?? '';
}

export function findDestination(doc: Document, key: string, direction: Direction): HTMLElement | null {
  const attr = direction === 'forward' ? 'data-morph-dest' : 'data-morph-key';
  return doc.querySelector<HTMLElement>(`[${attr}="${key}"]`);
}

export function nameMorph(doc: Document, el: HTMLElement, key: string): void {
  el.style.setProperty('view-transition-name', 'morph');
  const title = el.querySelector<HTMLElement>('[data-morph-title]') ?? doc.querySelector<HTMLElement>(`[data-morph-title="${key}"]`);
  title?.style.setProperty('view-transition-name', 'morph-title');
}

export function clearMorph(doc: Document): void {
  doc.querySelectorAll<HTMLElement>('[data-morph-key], [data-morph-dest], [data-morph-title]').forEach(el => {
    el.style.removeProperty('view-transition-name');
  });
}

function readArrivals(): Record<string, string> {
  try {
    return JSON.parse(sessionStorage.getItem(STORE) ?? '{}');
  } catch {
    return {};
  }
}

/** Remembers which tile a page was reached from, so Back can shrink into it. `null` forgets. */
export function rememberArrival(pathname: string, key: string | null): void {
  const arrivals = readArrivals();
  if (key) arrivals[pathname] = key;
  else delete arrivals[pathname];
  try {
    sessionStorage.setItem(STORE, JSON.stringify(arrivals));
  } catch {
    // Storage blocked: Back still works, it just cross-fades.
  }
}

export function arrivalFor(pathname: string): string | null {
  return readArrivals()[pathname] ?? null;
}

interface PreparationEvent extends Event {
  direction: Direction;
  navigationType?: 'push' | 'replace' | 'traverse';
  sourceElement?: Element;
  from: URL | string;
  to: URL | string;
}

interface SwapEvent extends Event {
  direction: Direction;
  swap: () => void;
  viewTransition: { finished: Promise<unknown>; ready?: Promise<unknown>; updateCallbackDone?: Promise<unknown>; skipTransition: () => void };
}

/**
 * Skips the browser's own page transition. Skipping rejects the promises still pending (`ready`) with an AbortError that
 * nothing listens to, and the browser logs that as an uncaught error: it did, on every tap of the nav (review U13).
 */
export function skipQuietly(transition: SwapEvent['viewTransition']): void {
  for (const promise of [transition.ready, transition.updateCallbackDone, transition.finished]) promise?.catch?.(() => {});
  transition.skipTransition();
}

/** How long a new page takes to fade in: long enough to see that it changed, and no longer. transitions.css has the same time. */
export const PAGE_FADE_MS = 200;

/** The new page's content rises in gently. A normal animation, so the page stays interactive. */
export function fadeIn(el: Element | null): void {
  el?.animate(
    [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }],
    { duration: PAGE_FADE_MS, easing: 'cubic-bezier(.22, 1, .36, 1)' },
  );
}

/**
 * Wires the morph into Astro's navigation lifecycle. Returns a function that unhooks it. `stays` says whether the page just swapped in is
 * the one that was there, kept in its place (keep-place.ts): fading that in would look like going somewhere.
 */
export function initMorph(env: { reduce: boolean; stays?: () => boolean }): () => void {
  let pending: { key: string; direction: Direction } | null = null;

  const onPreparation = (event: Event) => {
    if (env.reduce) return;
    const ev = event as PreparationEvent;
    clearMorph(document);
    pending = null;
    // For history navigations location already points at the destination; the page we're leaving is `from`.
    const leaving = new URL(ev.from, location.href).pathname;
    const origin = findOrigin(document, ev.direction, ev.sourceElement, arrivalFor(leaving));
    const key = origin ? morphKeyOf(origin) : null;
    // A fresh navigation with no origin (e.g. from the rail) clears any stale arrival for that page.
    // Browser back/forward never rewrites it, so Back keeps shrinking into the original tile.
    if (ev.direction === 'forward' && ev.navigationType !== 'traverse') rememberArrival(new URL(ev.to, location.href).pathname, key);
    if (!origin || !key) return;
    nameMorph(document, origin, key);
    pending = { key, direction: ev.direction };
  };

  const onSwap = (event: Event) => {
    const ev = event as SwapEvent;
    if (!pending) {
      // No tile morph: skip the browser's view transition. While one runs the whole page,
      // rail included, ignores hover and clicks, which breaks quick navigation.
      skipQuietly(ev.viewTransition);
      if (!env.reduce) {
        const swap = ev.swap;
        ev.swap = () => {
          swap();
          if (!env.stays?.()) fadeIn(document.querySelector('main'));
        };
      }
      return;
    }
    const { key, direction } = pending;
    pending = null;
    const swap = ev.swap;
    // Name the destination after the new page is in the DOM, before the browser snapshots it.
    ev.swap = () => {
      swap();
      const dest = findDestination(document, key, direction);
      if (dest) nameMorph(document, dest, key);
    };
    ev.viewTransition.finished.finally(() => clearMorph(document));
  };

  const onCalledOff = () => {
    clearMorph(document);
    pending = null;
  };

  document.addEventListener('astro:before-preparation', onPreparation);
  document.addEventListener('astro:before-swap', onSwap);
  document.addEventListener(CALLED_OFF, onCalledOff);
  return () => {
    document.removeEventListener('astro:before-preparation', onPreparation);
    document.removeEventListener('astro:before-swap', onSwap);
    document.removeEventListener(CALLED_OFF, onCalledOff);
  };
}
