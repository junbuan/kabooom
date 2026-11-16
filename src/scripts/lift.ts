import { createSpring } from './spring';

/** Where a tile wants to be: lifted on hover (real pointers only), pressed in on press. */
export function liftTargets(s: { hovering: boolean; pressed: boolean; canHover: boolean }): { scale: number; lift: number } {
  if (s.pressed) return { scale: 0.97, lift: 0.2 };
  if (s.hovering && s.canHover) return { scale: 1.025, lift: 1 };
  return { scale: 1, lift: 0 };
}

export function attachLift(el: HTMLElement, env: { canHover: boolean; reduce: boolean }): { reset(): void } {
  const scale = createSpring(1);
  const lift = createSpring(0);
  let hovering = false;
  let pressed = false;
  let running = false;
  let last: number | null = null;

  const render = () => {
    if (!env.reduce) el.style.transform = `scale(${+scale.x.toFixed(4)})`;
    // 0 = resting, 1 = lifted. The theme CSS turns this into depth (src/styles/tiles.css).
    el.style.setProperty('--lift', String(+lift.x.toFixed(3)));
  };

  const tick = (t: number) => {
    const dt = last === null ? 1 / 60 : Math.min((t - last) / 1000, 1 / 30);
    last = t;
    scale.step(dt);
    lift.step(dt);
    render();
    if (scale.settled() && lift.settled()) {
      running = false;
      last = null;
    } else requestAnimationFrame(tick);
  };

  const update = () => {
    const target = liftTargets({ hovering, pressed, canHover: env.canHover });
    scale.target = target.scale;
    lift.target = target.lift;
    if (!running) {
      running = true;
      requestAnimationFrame(tick);
    }
  };

  // A press can be let go anywhere on the page, so the window listens for it, but only while this is held: a listener
  // left on the window would keep the element, and the page it was on, in memory after every page change.
  const release = () => {
    window.removeEventListener('pointerup', release);
    pressed = false;
    update();
  };

  el.addEventListener('pointerenter', () => { hovering = true; update(); });
  el.addEventListener('pointerleave', () => { hovering = false; release(); });
  // Feedback on press, not on release.
  el.addEventListener('pointerdown', () => {
    pressed = true;
    update();
    window.addEventListener('pointerup', release);
  });
  el.addEventListener('pointercancel', release);

  render();
  return {
    reset() {
      hovering = pressed = false;
      scale.x = scale.target = 1;
      lift.x = lift.target = 0;
      scale.v = lift.v = 0;
      render();
    },
  };
}

const attached = new WeakSet<Element>();

/** Attaches Lift to every `[data-lift]` element not already set up. Safe to call on every page load. */
export function initLift(root: ParentNode = document): void {
  const env = {
    canHover: matchMedia('(hover: hover)').matches,
    reduce: matchMedia('(prefers-reduced-motion: reduce)').matches,
  };
  root.querySelectorAll<HTMLElement>('[data-lift]').forEach(el => {
    if (attached.has(el)) return;
    attached.add(el);
    attachLift(el, env);
  });
}
