import type { IconName } from '../lib/icons';

/**
 * Each icon can play a short animation of its own (after paulstamatiou.com, which uses Lottie).
 * Parts are picked out of the line icons in src/lib/icons.ts; origins are in the icon's 24×24 view box
 * (the stylesheet that hosts the icon sets transform-box: view-box). Every motion starts and ends at rest.
 */
interface Part {
  select: string;
  origin?: string;
  keyframes: Keyframe[];
  delay?: number;
}

const EASE = 'cubic-bezier(.45, 0, .25, 1)';

export const ICON_MOTION: Partial<Record<IconName, { duration: number; parts: Part[] }>> = {
  // The bell rings: it swings from its loop, and the clapper follows a beat behind, a little further.
  bell: {
    duration: 800,
    parts: [
      {
        select: 'path:not(:last-child)',
        origin: '12px 3.8px',
        keyframes: [
          { transform: 'none' },
          { transform: 'rotate(14deg)', offset: 0.15 },
          { transform: 'rotate(-11deg)', offset: 0.35 },
          { transform: 'rotate(7deg)', offset: 0.55 },
          { transform: 'rotate(-3deg)', offset: 0.75 },
          { transform: 'none' },
        ],
      },
      {
        select: 'path:last-child',
        origin: '12px 3.8px',
        delay: 60,
        keyframes: [
          { transform: 'none' },
          { transform: 'rotate(18deg)', offset: 0.15 },
          { transform: 'rotate(-14deg)', offset: 0.35 },
          { transform: 'rotate(9deg)', offset: 0.55 },
          { transform: 'rotate(-4deg)', offset: 0.75 },
          { transform: 'none' },
        ],
      },
    ],
  },
  // The calendar swings from its rings like it's hanging on a wall.
  calendar: {
    duration: 750,
    parts: [{
      select: 'rect, path',
      origin: '12px 2.5px',
      keyframes: [
        { transform: 'none' },
        { transform: 'rotate(-10deg)', offset: 0.2 },
        { transform: 'rotate(7deg)', offset: 0.45 },
        { transform: 'rotate(-3deg)', offset: 0.7 },
        { transform: 'none' },
      ],
    }],
  },
  // The roof hops up off the house and settles back down.
  home: {
    duration: 600,
    parts: [{
      select: 'path:first-child',
      keyframes: [{ transform: 'none' }, { transform: 'translateY(-2.5px)', offset: 0.35 }, { transform: 'translateY(.5px)', offset: 0.7 }, { transform: 'none' }],
    }],
  },
  // The head pops up and settles; the shoulders lift with it.
  person: {
    duration: 600,
    parts: [
      { select: 'circle', keyframes: [{ transform: 'none' }, { transform: 'translateY(-2.2px)', offset: 0.35 }, { transform: 'translateY(.5px)', offset: 0.7 }, { transform: 'none' }] },
      { select: 'path', origin: '12px 21px', keyframes: [{ transform: 'none' }, { transform: 'scaleY(1.06)', offset: 0.35 }, { transform: 'none' }] },
    ],
  },
  // The plus gives a quarter turn and swells a little, then settles back.
  plus: {
    duration: 500,
    parts: [{
      select: 'path',
      origin: '12px 12px',
      keyframes: [{ transform: 'none' }, { transform: 'rotate(90deg) scale(1.1)', offset: 0.5 }, { transform: 'none' }],
    }],
  },
};

const playing = new WeakMap<Element, Animation[]>();

const iconIn = (host: HTMLElement) => host.querySelector<SVGElement>('svg[data-icon]');

/**
 * Plays the animation of the icon inside `host` once. Started from script rather than a CSS :hover
 * animation, because the nav persists across page swaps and re-inserting it would restart CSS
 * animations under a resting pointer.
 */
export function playIcon(host: HTMLElement): void {
  const svg = iconIn(host);
  const motion = svg ? ICON_MOTION[svg.dataset.icon as IconName] : undefined;
  // Already playing: let it run rather than jump back to the start.
  if (!motion || !svg || playing.has(svg)) return;
  const runs: Animation[] = [];
  for (const part of motion.parts) {
    svg.querySelectorAll<SVGElement>(part.select).forEach(el => {
      if (part.origin) el.style.transformOrigin = part.origin;
      runs.push(el.animate(part.keyframes.map(k => ({ easing: EASE, ...k })), { duration: motion.duration, delay: part.delay ?? 0 }));
    });
  }
  if (!runs.length) return;
  playing.set(svg, runs);
  Promise.all(runs.map(run => run.finished))
    .catch(() => {})
    .finally(() => {
      if (playing.get(svg) === runs) playing.delete(svg);
    });
}

/** Stops the icon inside `host` on the spot, back at rest, so it doesn't play on after the pointer has left. */
export function stopIcon(host: HTMLElement): void {
  const svg = iconIn(host);
  if (!svg) return;
  playing.get(svg)?.forEach(run => run.cancel());
  playing.delete(svg);
}
