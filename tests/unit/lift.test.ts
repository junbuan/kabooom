import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { liftTargets, attachLift, initLift } from '../../src/scripts/lift';
import { manualFrames } from './frames';

/** The pointerup listeners on the window right now, kept up to date as they're added and removed. */
function windowPointerUpListeners(): Set<unknown> {
  const live = new Set<unknown>();
  const add = window.addEventListener.bind(window);
  const remove = window.removeEventListener.bind(window);
  vi.spyOn(window, 'addEventListener').mockImplementation((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
    if (type === 'pointerup') live.add(listener);
    add(type, listener, options);
  });
  vi.spyOn(window, 'removeEventListener').mockImplementation((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions) => {
    if (type === 'pointerup') live.delete(listener);
    remove(type, listener, options);
  });
  return live;
}

describe('liftTargets', () => {
  it('lifts on hover with a real pointer', () => {
    expect(liftTargets({ hovering: true, pressed: false, canHover: true })).toEqual({ scale: 1.025, lift: 1 });
  });
  it('ignores hover on touch devices', () => {
    expect(liftTargets({ hovering: true, pressed: false, canHover: false })).toEqual({ scale: 1, lift: 0 });
  });
  it('presses in on every device', () => {
    expect(liftTargets({ hovering: false, pressed: true, canHover: false })).toEqual({ scale: 0.97, lift: 0.2 });
  });
  it('rests otherwise', () => {
    expect(liftTargets({ hovering: false, pressed: false, canHover: true })).toEqual({ scale: 1, lift: 0 });
  });
});

describe('attachLift', () => {
  let el: HTMLElement;
  let frames: ReturnType<typeof manualFrames>;

  beforeEach(() => {
    frames = manualFrames();
    document.body.innerHTML = '<a href="#" data-lift>tile</a>';
    el = document.querySelector('a')!;
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('presses in on pointerdown, before any click', () => {
    attachLift(el, { canHover: true, reduce: false });
    el.dispatchEvent(new Event('pointerdown'));
    frames.flush(60);
    expect(el.style.transform).toBe('scale(0.97)');
  });

  it('springs back after pointerup', () => {
    attachLift(el, { canHover: false, reduce: false });
    el.dispatchEvent(new Event('pointerdown'));
    frames.flush(10);
    window.dispatchEvent(new Event('pointerup'));
    frames.flush(60);
    expect(el.style.transform).toBe('scale(1)');
  });

  it('listens on the window only while held, so a page that has gone leaves nothing behind', () => {
    const listening = windowPointerUpListeners();
    // Ten page changes, six tiles on each: every page load sets up the new page's tiles.
    for (let page = 0; page < 10; page++) {
      document.body.innerHTML = '<a href="#" data-lift>tile</a>'.repeat(6);
      initLift();
    }
    expect(listening.size).toBe(0);
    const tile = document.querySelector<HTMLElement>('[data-lift]')!;
    tile.dispatchEvent(new Event('pointerdown'));
    expect(listening.size).toBe(1);
    window.dispatchEvent(new Event('pointerup'));
    expect(listening.size).toBe(0);
  });

  it('lifts on hover', () => {
    attachLift(el, { canHover: true, reduce: false });
    el.dispatchEvent(new Event('pointerenter'));
    frames.flush(60);
    expect(el.style.transform).toBe('scale(1.025)');
    expect(el.style.getPropertyValue('--lift')).toBe('1');
  });

  it('never scales with reduced motion, but the depth still responds', () => {
    attachLift(el, { canHover: true, reduce: true });
    el.dispatchEvent(new Event('pointerenter'));
    frames.flush(60);
    expect(el.style.transform).toBe('');
    expect(el.style.getPropertyValue('--lift')).toBe('1');
  });

  it('publishes the pressed depth for the theme CSS to draw', () => {
    attachLift(el, { canHover: true, reduce: false });
    el.dispatchEvent(new Event('pointerdown'));
    frames.flush(60);
    expect(el.style.getPropertyValue('--lift')).toBe('0.2');
    expect(el.style.boxShadow).toBe('');
  });

  it('reset() returns to rest immediately', () => {
    const lift = attachLift(el, { canHover: true, reduce: false });
    el.dispatchEvent(new Event('pointerenter'));
    frames.flush(5);
    lift.reset();
    expect(el.style.transform).toBe('scale(1)');
    expect(el.style.getPropertyValue('--lift')).toBe('0');
  });
});
