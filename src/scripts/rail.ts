import { createSpring } from './spring';
import { playIcon, stopIcon } from './icon-motion';
import { bellBadge, bellLabel, sectionForPath, type Section } from '../lib/nav';
import { CALLED_OFF } from './send-failed';

/**
 * The dot and the count on the bell. The nav stays in place across pages, so what the server drew into it on the first page would
 * go stale; each page carries the answer on its <main> (`data-todo`, and `data-unread` for the count of new notifications), and the
 * nav follows the page that has just arrived.
 */
export function syncTodo(nav: ParentNode, doc: Document = document): void {
  const link = nav.querySelector<HTMLElement>('a[data-nav="notifications"]');
  const main = doc.querySelector('main');
  // A page that says nothing about it (no <main data-todo>) leaves the bell as it is.
  if (!link || !main || main.dataset.todo === undefined) return;
  setBell(link, Math.max(0, Math.floor(Number(main.dataset.unread)) || 0), main.dataset.todo === '1');
}

/** Draws the bell for `unread` new notifications and whether something is `waiting`. */
export function setBell(link: HTMLElement, unread: number, waiting: boolean): void {
  link.toggleAttribute('data-todo', waiting);
  if (unread > 0) link.dataset.unread = String(unread);
  else delete link.dataset.unread;
  const badge = link.querySelector('.badge');
  if (badge) badge.textContent = unread > 0 ? bellBadge(unread) : '';
  link.setAttribute('aria-label', bellLabel(unread, waiting));
}

/**
 * The nav pill. Hovering an item plays its icon's animation, cut short when the pointer leaves; the highlight
 * stays on the current page and only springs across when you pick another one. X and Y are separate springs so diagonal moves stay in sync.
 */
export function initRail(nav: HTMLElement, env: { canHover: boolean; reduce: boolean }): { setCurrent(section: Section | null): void } {
  const indicator = nav.querySelector<HTMLElement>('.indicator')!;
  const links = [...nav.querySelectorAll<HTMLElement>('a[data-nav]')];
  // A touch of bounce on arrival; low enough that the overshoot stays inside the rail's padding.
  const x = createSpring(0, { response: 0.45, damping: 0.8 });
  const y = createSpring(0, { response: 0.45, damping: 0.8 });
  let current = (nav.querySelector<HTMLElement>('[aria-current="page"]')?.dataset.nav ?? null) as Section | null;
  let running = false;
  let last: number | null = null;

  const linkFor = (section: Section | null) => links.find(l => l.dataset.nav === section);
  const render = () => {
    indicator.style.transform = `translate(${+x.x.toFixed(2)}px, ${+y.x.toFixed(2)}px)`;
  };

  const tick = (t: number) => {
    const dt = last === null ? 1 / 60 : Math.min((t - last) / 1000, 1 / 30);
    last = t;
    x.step(dt);
    y.step(dt);
    render();
    if (x.settled() && y.settled()) {
      running = false;
      last = null;
    } else requestAnimationFrame(tick);
  };

  function moveTo(link: HTMLElement | undefined, instant = false) {
    if (!link) return;
    x.target = link.offsetLeft - 4;
    y.target = link.offsetTop - 4;
    if (instant || env.reduce) {
      x.x = x.target;
      y.x = y.target;
      x.v = y.v = 0;
      render();
      return;
    }
    if (!running) {
      running = true;
      requestAnimationFrame(tick);
    }
  }

  function setCurrent(section: Section | null) {
    const wasHidden = indicator.hasAttribute('data-hidden');
    current = section;
    for (const link of links) {
      if (link.dataset.nav === section) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    if (!section) {
      indicator.setAttribute('data-hidden', '');
      return;
    }
    indicator.removeAttribute('data-hidden');
    // Coming back from a page with no rail item, appear in place rather than sliding from a stale spot.
    moveTo(linkFor(section), wasHidden);
  }

  if (env.canHover && !env.reduce) {
    for (const link of links) {
      link.addEventListener('pointerenter', ev => {
        // Hybrid devices report hover support too; a finger landing on an icon isn't a hover.
        if ((ev as PointerEvent).pointerType !== 'touch') playIcon(link);
      });
      link.addEventListener('pointerleave', () => stopIcon(link));
    }
  }
  // Respond the moment a navigation starts, not after the next page has downloaded;
  // after-swap then confirms (it also covers navigations that end somewhere else).
  document.addEventListener('astro:before-preparation', ev => {
    setCurrent(sectionForPath(new URL((ev as Event & { to: URL | string }).to, location.href).pathname));
  });
  document.addEventListener('astro:after-swap', () => {
    setCurrent(sectionForPath(location.pathname));
    syncTodo(nav);
  });
  document.addEventListener(CALLED_OFF, () => setCurrent(sectionForPath(location.pathname)));
  addEventListener('resize', () => moveTo(linkFor(current), true));

  syncTodo(nav);
  if (current) moveTo(linkFor(current), true);
  else indicator.setAttribute('data-hidden', '');

  return { setCurrent };
}
