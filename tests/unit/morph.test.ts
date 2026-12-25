import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fadeIn, findOrigin, findDestination, morphKeyOf, nameMorph, clearMorph, PAGE_FADE_MS, rememberArrival, arrivalFor, initMorph } from '../../src/scripts/morph';
import { CALLED_OFF } from '../../src/scripts/send-failed';

const homeHtml = `<div class="grid">${['projects', 'about-me', 'events', 'skills', 'experience', 'beyond']
  .map(k => `<a href="#" class="tile" data-morph-key="${k}"><div class="body"><h3 data-morph-title>${k}</h3></div></a>`)
  .join('')}</div>`;
const aboutHtml = ['about-me', 'skills', 'experience', 'beyond']
  .map(k => `<section class="block" id="${k}" data-morph-dest="${k}"><h2 data-morph-title>${k}</h2></section>`)
  .join('');
const detailHtml = `<article class="detail"><div class="cover" data-morph-dest="project-x"></div><h1 data-morph-title="project-x">x</h1></article>`;
const listHtml = `<a class="card" data-morph-key="project-x"><div class="cover"></div><h3 data-morph-title>x</h3></a>`;

let dispose: (() => void) | undefined;
afterEach(() => { dispose?.(); dispose = undefined; });

const parse = (html: string) => new DOMParser().parseFromString(`<!doctype html><body>${html}</body>`, 'text/html');
const nameOf = (el: Element) => (el as HTMLElement).style.getPropertyValue('view-transition-name');
const named = (doc: Document, name: string) => [...doc.querySelectorAll('*')].filter(el => nameOf(el) === name);

describe('finding the elements to morph', () => {
  it('uses the clicked tile as the origin, even when its title was clicked', () => {
    const home = parse(homeHtml);
    const tile = home.querySelector('[data-morph-key="skills"]')!;
    expect(findOrigin(home, 'forward', tile.querySelector('h3')!, null)).toBe(tile);
  });
  it('has no origin for links that are not morph origins', () => {
    const home = parse(homeHtml + '<a id="plain" href="#">x</a>');
    expect(findOrigin(home, 'forward', home.getElementById('plain')!, null)).toBeNull();
  });
  it('finds the destination block on the next page', () => {
    expect(findDestination(parse(aboutHtml), 'skills', 'forward')?.id).toBe('skills');
  });
  it('going back, starts from the block we arrived at and lands on the tile we came from', () => {
    expect(findOrigin(parse(aboutHtml), 'back', undefined, 'skills')?.id).toBe('skills');
    const home = parse(homeHtml);
    expect(findDestination(home, 'skills', 'back')).toBe(home.querySelector('[data-morph-key="skills"]'));
  });
  it('reads the key from either side', () => {
    const home = parse(homeHtml);
    const about = parse(aboutHtml);
    expect(morphKeyOf(home.querySelector<HTMLElement>('[data-morph-key="events"]')!)).toBe('events');
    expect(morphKeyOf(about.querySelector<HTMLElement>('#beyond')!)).toBe('beyond');
  });
});

describe('naming', () => {
  it('names only the clicked tile and its title', () => {
    const home = parse(homeHtml);
    const tile = home.querySelector<HTMLElement>('[data-morph-key="skills"]')!;
    nameMorph(home, tile, 'skills');
    expect(named(home, 'morph')).toEqual([tile]);
    expect(named(home, 'morph-title')).toEqual([tile.querySelector('h3')]);
  });
  it('finds a detail page title that sits beside the cover', () => {
    const detail = parse(detailHtml);
    nameMorph(detail, findDestination(detail, 'project-x', 'forward')!, 'project-x');
    expect(named(detail, 'morph-title')[0].tagName).toBe('H1');
  });
  it('clears every name', () => {
    const home = parse(homeHtml);
    nameMorph(home, home.querySelector<HTMLElement>('[data-morph-key="skills"]')!, 'skills');
    clearMorph(home);
    expect(named(home, 'morph')).toEqual([]);
    expect(named(home, 'morph-title')).toEqual([]);
  });
});

describe('remembering how we arrived', () => {
  beforeEach(() => sessionStorage.clear());
  it('round-trips a key per page', () => {
    rememberArrival('/about', 'skills');
    expect(arrivalFor('/about')).toBe('skills');
  });
  it('forgets when given null', () => {
    rememberArrival('/about', 'skills');
    rememberArrival('/about', null);
    expect(arrivalFor('/about')).toBeNull();
  });
  it('survives blocked storage', () => {
    const blocked = () => { throw new Error('blocked'); };
    vi.stubGlobal('sessionStorage', { getItem: blocked, setItem: blocked });
    expect(() => rememberArrival('/about', 'skills')).not.toThrow();
    expect(arrivalFor('/about')).toBeNull();
    vi.unstubAllGlobals();
  });
});

describe('initMorph wiring to Astro navigation events', () => {
  const navigate = (prep: Record<string, unknown>, nextHtml: string) => {
    let finish!: () => void;
    const finished = new Promise<void>(r => { finish = r; });
    document.dispatchEvent(Object.assign(new Event('astro:before-preparation'), prep));
    const swapEvent = Object.assign(new Event('astro:before-swap'), {
      direction: prep.direction,
      swap: () => { document.body.innerHTML = nextHtml; },
      viewTransition: { finished, skipTransition: vi.fn() },
    });
    document.dispatchEvent(swapEvent);
    return { swapEvent, finish, finished };
  };

  beforeEach(() => {
    sessionStorage.clear();
    history.replaceState({}, '', '/');
    document.body.innerHTML = homeHtml;
  });

  it('morphs the clicked tile into its block, then clears the names', async () => {
    dispose = initMorph({ reduce: false });
    const tile = document.querySelector<HTMLElement>('[data-morph-key="skills"]')!;
    document.dispatchEvent(Object.assign(new Event('astro:before-preparation'), {
      direction: 'forward', sourceElement: tile.querySelector('h3'), to: new URL('http://localhost/about#skills'),
    }));
    expect(named(document, 'morph')).toEqual([tile]);
    let finish!: () => void;
    const finished = new Promise<void>(r => { finish = r; });
    const swapEvent = Object.assign(new Event('astro:before-swap'), {
      direction: 'forward', swap: () => { document.body.innerHTML = aboutHtml; }, viewTransition: { finished, skipTransition: vi.fn() },
    });
    document.dispatchEvent(swapEvent);
    (swapEvent as any).swap();
    expect(named(document, 'morph').map(el => el.id)).toEqual(['skills']);
    expect(arrivalFor('/about')).toBe('skills');
    finish();
    await finished;
    await Promise.resolve();
    expect(named(document, 'morph')).toEqual([]);
  });

  it('takes the names back when the change is called off, and grows nothing out of the next one', () => {
    dispose = initMorph({ reduce: false });
    const tile = document.querySelector<HTMLElement>('[data-morph-key="skills"]')!;
    document.dispatchEvent(Object.assign(new Event('astro:before-preparation'), { direction: 'forward', sourceElement: tile, to: new URL('http://localhost/about') }));
    document.dispatchEvent(new Event(CALLED_OFF));
    expect(named(document, 'morph')).toEqual([]);
    const skipTransition = vi.fn();
    document.dispatchEvent(Object.assign(new Event('astro:before-swap'), { direction: 'forward', swap: () => {}, viewTransition: { finished: Promise.resolve(), skipTransition } }));
    // No tile is growing, so the browser's own transition is skipped, as for any plain change.
    expect(skipTransition).toHaveBeenCalledOnce();
  });

  it('names nothing when the visitor prefers reduced motion', () => {
    dispose = initMorph({ reduce: true });
    const { swapEvent } = navigate({ direction: 'forward', sourceElement: document.querySelector('[data-morph-key="skills"]'), to: 'http://localhost/about' }, aboutHtml);
    expect(named(document, 'morph')).toEqual([]);
    (swapEvent as any).swap();
    expect(named(document, 'morph')).toEqual([]);
  });
});

describe('initMorph with history navigation', () => {
  // For back/forward, Astro has already moved location to the destination when it fires
  // astro:before-preparation; the page being left is in `from`.
  it('shrinks the cover back into the card it came from', () => {
    sessionStorage.clear();
    rememberArrival('/projects/x', 'project-x');
    document.body.innerHTML = detailHtml;
    history.replaceState({}, '', '/projects');
    dispose = initMorph({ reduce: false });
    document.dispatchEvent(Object.assign(new Event('astro:before-preparation'), {
      direction: 'back', navigationType: 'traverse', from: new URL('http://localhost/projects/x'), to: new URL('http://localhost/projects'),
    }));
    expect(named(document, 'morph').map(el => el.className)).toEqual(['cover']);
    const swapEvent = Object.assign(new Event('astro:before-swap'), {
      direction: 'back', swap: () => { document.body.innerHTML = listHtml; }, viewTransition: { finished: new Promise(() => {}), skipTransition: vi.fn() },
    });
    document.dispatchEvent(swapEvent);
    (swapEvent as any).swap();
    expect(named(document, 'morph').map(el => el.className)).toEqual(['card']);
  });

  it('keeps the remembered arrival when the browser Forward button revisits a page', () => {
    sessionStorage.clear();
    rememberArrival('/projects/x', 'project-x');
    document.body.innerHTML = listHtml;
    history.replaceState({}, '', '/projects/x');
    dispose = initMorph({ reduce: false });
    document.dispatchEvent(Object.assign(new Event('astro:before-preparation'), {
      direction: 'forward', navigationType: 'traverse', from: new URL('http://localhost/projects'), to: new URL('http://localhost/projects/x'),
    }));
    expect(arrivalFor('/projects/x')).toBe('project-x');
  });
});

describe('which navigations use the browser transition', () => {
  const swapWith = (prep: Record<string, unknown>, nextHtml: string) => {
    const skipTransition = vi.fn();
    document.dispatchEvent(Object.assign(new Event('astro:before-preparation'), prep));
    const ev = Object.assign(new Event('astro:before-swap'), {
      direction: prep.direction,
      swap: () => { document.body.innerHTML = nextHtml; },
      viewTransition: { finished: new Promise(() => {}), skipTransition },
    });
    document.dispatchEvent(ev);
    return { skipTransition, ev };
  };

  beforeEach(() => {
    sessionStorage.clear();
    history.replaceState({}, '', '/');
    document.body.innerHTML = homeHtml + '<main><a id="plain" href="/contact">plain</a></main>';
  });

  it('skips it when nothing morphs, so the page never freezes', () => {
    dispose = initMorph({ reduce: false });
    const { skipTransition } = swapWith({ direction: 'forward', sourceElement: document.getElementById('plain'), from: 'http://localhost/', to: 'http://localhost/contact' }, '<main>contact</main>');
    expect(skipTransition).toHaveBeenCalledOnce();
  });

  // Review U13: skipping a transition rejects its `ready` promise with an AbortError, and nothing was listening.
  it('skips it without leaving an unhandled rejection behind', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      dispose = initMorph({ reduce: false });
      let rejectReady!: (reason: unknown) => void;
      const ready = new Promise<void>((_, reject) => { rejectReady = reject; });
      document.dispatchEvent(Object.assign(new Event('astro:before-preparation'), {
        direction: 'forward', sourceElement: document.getElementById('plain'), from: 'http://localhost/', to: 'http://localhost/contact',
      }));
      document.dispatchEvent(Object.assign(new Event('astro:before-swap'), {
        direction: 'forward',
        swap: () => { document.body.innerHTML = '<main>contact</main>'; },
        viewTransition: { finished: new Promise(() => {}), ready, skipTransition: () => rejectReady(new DOMException('Transition was skipped', 'AbortError')) },
      }));
      await new Promise(resolve => setTimeout(resolve, 20));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('keeps it for a tile morph', () => {
    dispose = initMorph({ reduce: false });
    const { skipTransition } = swapWith({ direction: 'forward', sourceElement: document.querySelector('[data-morph-key="skills"]'), from: 'http://localhost/', to: 'http://localhost/about#skills' }, aboutHtml);
    expect(skipTransition).not.toHaveBeenCalled();
  });

  it('skips it for everything under reduced motion', () => {
    dispose = initMorph({ reduce: true });
    const { skipTransition } = swapWith({ direction: 'forward', sourceElement: document.querySelector('[data-morph-key="skills"]'), from: 'http://localhost/', to: 'http://localhost/about#skills' }, aboutHtml);
    expect(skipTransition).toHaveBeenCalledOnce();
  });
});

/**
 * An ordinary page fades in by the script, and what surrounds a tile that grows into a page fades in by transitions.css. It is one look, so
 * it takes one time: change both together.
 */
describe('the fade between pages', () => {
  it('is for a new page, not for one that stays where it was after a button press', () => {
    const animate = vi.fn();
    const original = Element.prototype.animate;
    Element.prototype.animate = animate;
    try {
      let kept = false;
      // Whether the page is kept in its place is known only once it has been swapped in.
      dispose = initMorph({ reduce: false, stays: () => kept });
      const swapIn = (keep: boolean) => {
        const ev = Object.assign(new Event('astro:before-swap'), {
          direction: 'forward',
          swap: () => { document.body.innerHTML = '<main>bill</main>'; kept = keep; },
          viewTransition: { finished: new Promise(() => {}), skipTransition: vi.fn() },
        });
        document.dispatchEvent(ev);
        ev.swap();
      };
      swapIn(true);
      expect(animate).not.toHaveBeenCalled();
      swapIn(false);
      expect(animate).toHaveBeenCalledOnce();
    } finally {
      Element.prototype.animate = original;
    }
  });
  it('takes a fifth of a second, in the script and in the stylesheet', () => {
    const main = document.createElement('main');
    const animate = vi.fn();
    main.animate = animate;
    fadeIn(main);
    expect(PAGE_FADE_MS).toBe(200);
    expect(animate).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ duration: PAGE_FADE_MS }));
    expect(readFileSync('src/styles/transitions.css', 'utf8')).toMatch(/::view-transition-new\(root\) \{ animation: \.2s [^}]*vt-in; \}/);
  });
});
