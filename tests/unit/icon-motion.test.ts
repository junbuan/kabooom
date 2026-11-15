import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ICON_BODIES, type IconName } from '../../src/lib/icons';
import { ICON_MOTION, playIcon, stopIcon } from '../../src/scripts/icon-motion';

const hostWith = (name: string) => {
  const host = document.createElement('a');
  host.innerHTML = `<svg viewBox="0 0 24 24" data-icon="${name}">${ICON_BODIES[name as IconName] ?? ''}</svg>`;
  return host;
};

describe('ICON_MOTION', () => {
  it('covers the bell, the calendar, the home, the person and the plus', () => expect(Object.keys(ICON_MOTION).sort()).toEqual(['bell', 'calendar', 'home', 'person', 'plus']));

  it.each(Object.entries(ICON_MOTION))('%s: every animated part exists in its icon', (name, motion) => {
    const svg = hostWith(name).querySelector('svg')!;
    for (const part of motion!.parts) expect(svg.querySelectorAll(part.select).length, part.select).toBeGreaterThan(0);
  });

  it.each(Object.entries(ICON_MOTION))('%s: starts and ends at rest', (_, motion) => {
    for (const part of motion!.parts) {
      expect(part.keyframes[0].transform).toBe('none');
      expect(part.keyframes.at(-1)!.transform).toBe('none');
    }
  });
});

describe('playIcon and stopIcon', () => {
  let animate: ReturnType<typeof vi.fn>;
  let cancel: ReturnType<typeof vi.fn>;
  let finishers: (() => void)[];

  beforeEach(() => {
    finishers = [];
    cancel = vi.fn();
    animate = vi.fn(() => ({ finished: new Promise<void>(resolve => finishers.push(resolve)), cancel }));
    Element.prototype.animate = animate as unknown as Element['animate'];
  });
  afterEach(() => { delete (Element.prototype as Partial<Element>).animate; });

  it('animates each part with the motion\'s duration', () => {
    playIcon(hostWith('person'));
    expect(animate).toHaveBeenCalledTimes(2);
    expect(animate.mock.calls[0][1]).toMatchObject({ duration: ICON_MOTION.person!.duration });
  });

  it('does not restart while it is playing, and plays again once finished', async () => {
    const host = hostWith('calendar');
    playIcon(host);
    const first = animate.mock.calls.length;
    playIcon(host);
    expect(animate.mock.calls.length).toBe(first);
    finishers.splice(0).forEach(f => f());
    await new Promise(resolve => setTimeout(resolve, 0));
    playIcon(host);
    expect(animate.mock.calls.length).toBeGreaterThan(first);
  });

  it('stopIcon cancels what is playing', () => {
    const host = hostWith('calendar');
    playIcon(host);
    stopIcon(host);
    expect(cancel).toHaveBeenCalled();
  });

  it('ignores a host whose icon has no motion', () => {
    expect(() => playIcon(hostWith('unknown'))).not.toThrow();
    expect(() => playIcon(document.createElement('a'))).not.toThrow();
    expect(animate).not.toHaveBeenCalled();
  });
});
