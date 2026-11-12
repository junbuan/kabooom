/**
 * A spring in Apple's terms: `response` (seconds, how quickly it gets there) and
 * `damping` (1 = no overshoot, lower = bouncier). Retargeting keeps the current
 * position and velocity, so motion stays continuous when interrupted.
 */
export interface Spring {
  x: number;
  v: number;
  target: number;
  step(dt: number): void;
  settled(): boolean;
}

const MAX_SUBSTEP = 1 / 240;

export function createSpring(value: number, opts: { response?: number; damping?: number } = {}): Spring {
  const response = opts.response ?? 0.35;
  const damping = opts.damping ?? 1;
  const k = (2 * Math.PI / response) ** 2;
  const c = (4 * Math.PI * damping) / response;
  return {
    x: value,
    v: 0,
    target: value,
    step(dt) {
      // Fixed small substeps keep the integration stable and free of numerical overshoot.
      for (let left = dt; left > 0; left -= MAX_SUBSTEP) {
        const h = Math.min(left, MAX_SUBSTEP);
        this.v += (-k * (this.x - this.target) - c * this.v) * h;
        this.x += this.v * h;
      }
      if (this.settled()) {
        this.x = this.target;
        this.v = 0;
      }
    },
    settled() {
      return Math.abs(this.x - this.target) < 1e-4 && Math.abs(this.v) < 1e-3;
    },
  };
}

/** A critically damped spring curve as CSS `linear()`, for view transitions. */
export function springEasing(response: number, duration: number, samples: number): string {
  const w = (2 * Math.PI) / response;
  const points: string[] = [];
  for (let i = 0; i <= samples; i++) {
    const t = (duration * i) / samples;
    points.push(String(+(1 - (1 + w * t) * Math.exp(-w * t)).toFixed(4)));
  }
  points[points.length - 1] = '1';
  return `linear(${points.join(',')})`;
}
