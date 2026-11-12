import { describe, it, expect } from 'vitest';
import { createSpring, springEasing } from '../../src/scripts/spring';

describe('createSpring', () => {
  it('settles on its target within a second without overshooting', () => {
    const s = createSpring(0);
    s.target = 1;
    let max = 0;
    for (let i = 0; i < 120; i++) {
      s.step(1 / 120);
      max = Math.max(max, s.x);
    }
    expect(s.settled()).toBe(true);
    expect(max).toBeLessThanOrEqual(1 + 1e-6);
  });

  it('keeps its velocity when retargeted mid-flight', () => {
    const r = createSpring(0);
    r.target = 1;
    for (let i = 0; i < 10; i++) r.step(1 / 120);
    const v = r.v;
    r.target = 0;
    expect(r.v).toBe(v);
  });

  it('overshoots when under-damped', () => {
    const s = createSpring(0, { response: 0.38, damping: 0.5 });
    s.target = 1;
    let max = 0;
    for (let i = 0; i < 240; i++) {
      s.step(1 / 120);
      max = Math.max(max, s.x);
    }
    expect(max).toBeGreaterThan(1.01);
  });

  it('starts settled at rest', () => expect(createSpring(3).settled()).toBe(true));
});

describe('springEasing', () => {
  const e = springEasing(0.4, 0.6, 30);
  const values = e.slice('linear('.length, -1).split(',').map(Number);

  it('produces a CSS linear() curve from 0 to 1', () => {
    expect(e.startsWith('linear(0,')).toBe(true);
    expect(e.endsWith(',1)')).toBe(true);
  });
  it('has samples + 1 points', () => expect(values.length).toBe(31));
  it('never goes backwards', () => {
    for (let i = 1; i < values.length; i++) expect(values[i]).toBeGreaterThanOrEqual(values[i - 1]);
  });
});

describe('the page-morph curve in transitions.css', () => {
  it('matches springEasing(0.4, 0.6, 30), so the CSS and the physics never drift apart', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync('src/styles/transitions.css', 'utf8');
    expect(css).toContain(`--spring: ${springEasing(0.4, 0.6, 30)};`);
  });
});
