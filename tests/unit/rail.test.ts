import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { initRail, syncTodo } from '../../src/scripts/rail';
import { CALLED_OFF } from '../../src/scripts/send-failed';
import { manualFrames } from './frames';

const sections = ['events', 'account'];
let nav: HTMLElement;
let indicator: HTMLElement;
let frames: ReturnType<typeof manualFrames>;

const linkFor = (s: string) => nav.querySelector<HTMLElement>(`[data-nav="${s}"]`)!;

beforeEach(() => {
  frames = manualFrames();
  document.body.innerHTML = `<aside class="rail"><nav aria-label="Main"><div class="indicator"></div>${sections
    .map(s => `<a href="/${s === 'events' ? '' : s}" data-nav="${s}"${s === 'events' ? ' aria-current="page"' : ''}></a>`)
    .join('')}</nav></aside>`;
  nav = document.querySelector('nav')!;
  indicator = nav.querySelector('.indicator')!;
  // happy-dom has no layout: give each link a vertical position 52px apart.
  sections.forEach((s, i) => {
    Object.defineProperty(linkFor(s), 'offsetLeft', { value: 4 });
    Object.defineProperty(linkFor(s), 'offsetTop', { value: 4 + i * 52 });
  });
});

const current = () => [...nav.querySelectorAll<HTMLElement>('[aria-current="page"]')].map(a => a.dataset.nav);

describe('initRail', () => {
  it('marks only the current section', () => {
    initRail(nav, { canHover: true, reduce: false }).setCurrent('account');
    expect(current()).toEqual(['account']);
  });

  it('springs the indicator to the current section', () => {
    initRail(nav, { canHover: true, reduce: false }).setCurrent('account');
    frames.flush(90);
    expect(indicator.style.transform).toBe('translate(0px, 52px)');
  });

  it('jumps straight there with reduced motion', () => {
    initRail(nav, { canHover: true, reduce: true }).setCurrent('account');
    expect(indicator.style.transform).toBe('translate(0px, 52px)');
  });

  it('starts at the current section without animating', () => {
    initRail(nav, { canHover: true, reduce: false });
    expect(indicator.style.transform).toBe('translate(0px, 0px)');
  });

  it('hides the indicator on pages outside the rail', () => {
    const rail = initRail(nav, { canHover: true, reduce: false });
    rail.setCurrent(null);
    expect(indicator.hasAttribute('data-hidden')).toBe(true);
    expect(current()).toEqual([]);
    rail.setCurrent('account');
    expect(indicator.hasAttribute('data-hidden')).toBe(false);
  });

  it('keeps the highlight on the current item while other items are hovered', () => {
    initRail(nav, { canHover: true, reduce: false }).setCurrent('account');
    frames.flush(90);
    linkFor('events').dispatchEvent(new Event('pointerenter'));
    frames.flush(90);
    expect(indicator.style.transform).toBe('translate(0px, 52px)');
    nav.dispatchEvent(new Event('pointerleave'));
    frames.flush(90);
    expect(indicator.style.transform).toBe('translate(0px, 52px)');
  });

  it('goes back to the page being shown when a change to another is called off', () => {
    history.replaceState({}, '', '/events');
    initRail(nav, { canHover: true, reduce: true });
    document.dispatchEvent(Object.assign(new Event('astro:before-preparation'), { to: new URL('/account', location.href) }));
    expect(current()).toEqual(['account']);
    document.dispatchEvent(new Event(CALLED_OFF));
    expect(current()).toEqual(['events']);
  });

  it('updates after a client-side navigation', () => {
    initRail(nav, { canHover: true, reduce: true });
    history.pushState({}, '', '/account');
    document.dispatchEvent(new Event('astro:after-swap'));
    expect(current()).toEqual(['account']);
  });
});

describe('initRail responds as soon as navigation starts', () => {
  it('moves to the destination section on astro:before-preparation, before the page has loaded', () => {
    initRail(nav, { canHover: true, reduce: true });
    document.dispatchEvent(Object.assign(new Event('astro:before-preparation'), { to: new URL('http://localhost/account') }));
    expect(current()).toEqual(['account']);
    expect(indicator.style.transform).toBe('translate(0px, 52px)');
  });

  it('does not slide back to the old page when the pointer leaves mid-navigation', () => {
    initRail(nav, { canHover: true, reduce: true });
    linkFor('events').dispatchEvent(new Event('pointerenter'));
    document.dispatchEvent(Object.assign(new Event('astro:before-preparation'), { to: new URL('http://localhost/account') }));
    nav.dispatchEvent(new Event('pointerleave'));
    expect(indicator.style.transform).toBe('translate(0px, 52px)');
  });
});

describe('rail icon hover animation', () => {
  let animate: ReturnType<typeof vi.fn>;
  let finishers: (() => void)[];
  const finish = () => finishers.splice(0).forEach(f => f());

  beforeEach(() => {
    // happy-dom has no Web Animations: record calls and finish them on demand.
    finishers = [];
    animate = vi.fn(() => {
      const finished = new Promise<void>(resolve => finishers.push(resolve));
      return { finished, cancel: vi.fn() };
    });
    Element.prototype.animate = animate as unknown as Element['animate'];
    linkFor('account').innerHTML = '<svg viewBox="0 0 24 24" data-icon="person"><circle cx="12" cy="8" r="4"></circle><path d="M4 21"></path></svg>';
  });
  afterEach(() => {
    delete (Element.prototype as Partial<Element>).animate;
  });

  it('plays when the pointer arrives on an icon', () => {
    initRail(nav, { canHover: true, reduce: false });
    linkFor('account').dispatchEvent(new Event('pointerenter'));
    expect(animate).toHaveBeenCalled();
  });

  it('does not restart while it is still playing, and plays again on the next visit', async () => {
    initRail(nav, { canHover: true, reduce: false });
    linkFor('account').dispatchEvent(new Event('pointerenter'));
    const first = animate.mock.calls.length;
    linkFor('account').dispatchEvent(new Event('pointerenter'));
    expect(animate.mock.calls.length).toBe(first);
    finish();
    await new Promise(resolve => setTimeout(resolve, 0));
    linkFor('account').dispatchEvent(new Event('pointerenter'));
    expect(animate.mock.calls.length).toBeGreaterThan(first);
  });

  it('never plays on touch devices', () => {
    initRail(nav, { canHover: false, reduce: false });
    linkFor('account').dispatchEvent(new Event('pointerenter'));
    expect(animate).not.toHaveBeenCalled();
  });

  it('stays still with reduced motion', () => {
    initRail(nav, { canHover: true, reduce: true });
    linkFor('account').dispatchEvent(new Event('pointerenter'));
    expect(animate).not.toHaveBeenCalled();
  });
});

// Review #1: the dot on the bell, and the count of new notifications. The nav is kept across page changes, so each page says on its
// <main> whether something waits and how many are new.
describe('syncTodo', () => {
  const page = (todo: string | null, unread?: string) => {
    document.body.innerHTML = `<aside class="rail"><nav aria-label="Main"><a href="/notifications" data-nav="notifications" aria-label="Alerts"><span class="dot"></span><span class="badge"></span></a><a href="/events" data-nav="events" aria-label="Events"></a></nav></aside>`
      + `<main${todo === null ? '' : ` data-todo="${todo}"`}${unread === undefined ? '' : ` data-unread="${unread}"`}></main>`;
    return document.querySelector('nav')!;
  };
  const bell = () => document.querySelector<HTMLElement>('[data-nav="notifications"]')!;

  it('puts the dot on while the page says something is waiting, and says so to screen readers', () => {
    syncTodo(page('1'));
    expect(bell().hasAttribute('data-todo')).toBe(true);
    expect(bell().getAttribute('aria-label')).toBe('Alerts, something is waiting for you');
    expect(document.querySelector('[data-nav="events"]')!.hasAttribute('data-todo')).toBe(false);
  });

  it('takes it off when the next page says nothing is', () => {
    const nav = page('1');
    syncTodo(nav);
    document.querySelector('main')!.dataset.todo = '0';
    syncTodo(nav);
    expect(bell().hasAttribute('data-todo')).toBe(false);
    expect(bell().getAttribute('aria-label')).toBe('Alerts');
  });

  it('leaves the bell alone on a page that says nothing about it', () => {
    const nav = page('1');
    syncTodo(nav);
    document.querySelector('main')!.removeAttribute('data-todo');
    syncTodo(nav);
    expect(bell().hasAttribute('data-todo')).toBe(true);
  });

  it('counts the new notifications on the bell, and follows the next page', () => {
    const nav = page('0', '3');
    syncTodo(nav);
    expect(bell().dataset.unread).toBe('3');
    expect(bell().querySelector('.badge')!.textContent).toBe('3');
    expect(bell().getAttribute('aria-label')).toBe('Alerts, 3 new');
    const main = document.querySelector('main')!;
    main.dataset.unread = '14';
    syncTodo(nav);
    expect(bell().querySelector('.badge')!.textContent).toBe('9+');
    main.dataset.unread = '0';
    syncTodo(nav);
    expect(bell().hasAttribute('data-unread')).toBe(false);
    expect(bell().querySelector('.badge')!.textContent).toBe('');
  });
});
