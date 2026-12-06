import { describe, it, expect } from 'vitest';
import { splitByMeal, splitEqually } from '../../src/lib/bills/split';

const asObject = (shares: Map<string, number>) => Object.fromEntries(shares);
const sum = (shares: Map<string, number>) => [...shares.values()].reduce((a, b) => a + b, 0);

describe('splitByMeal', () => {
  it('reproduces the worked example in the design (§7)', () => {
    const shares = splitByMeal(27550, [
      { key: 'aina', mealSen: 6000 }, { key: 'fariq', mealSen: 5000 }, { key: 'junhao', mealSen: 5000 },
      { key: 'mei', mealSen: 4000 }, { key: 'lim', mealSen: 3000 },
    ]);
    expect(asObject(shares)).toEqual({ aina: 7187, fariq: 5989, junhao: 5989, mei: 4791, lim: 3594 });
  });
  it('shares a discount the same way', () =>
    expect(asObject(splitByMeal(9000, [{ key: 'a', mealSen: 5000 }, { key: 'b', mealSen: 5000 }]))).toEqual({ a: 4500, b: 4500 }));
  it('charges nothing to a meal of zero', () =>
    expect(asObject(splitByMeal(1000, [{ key: 'a', mealSen: 1000 }, { key: 'b', mealSen: 0 }]))).toEqual({ a: 1000, b: 0 }));
  it('gives a spare sen to the larger remainder, then the larger meal, then whoever is listed first', () => {
    expect(asObject(splitByMeal(100, [{ key: 'a', mealSen: 1 }, { key: 'b', mealSen: 2 }]))).toEqual({ a: 33, b: 67 });
    expect(asObject(splitByMeal(100, [{ key: 'a', mealSen: 1 }, { key: 'b', mealSen: 1 }, { key: 'c', mealSen: 1 }]))).toEqual({ a: 34, b: 33, c: 33 });
  });
  it('stays exact when a meal times the total is more than a double can hold', () => {
    // A meal in a currency with no cents can be up to 999,999,999 on a bill of up to RM 99,999.99: the product passes 2^53.
    expect(asObject(splitByMeal(9999999, [{ key: 'a', mealSen: 999999999 }, { key: 'b', mealSen: 999999998 }]))).toEqual({ a: 5000000, b: 4999999 });
    expect(asObject(splitByMeal(9999999, [{ key: 'a', mealSen: 999999999 }, { key: 'b', mealSen: 999999997 }, { key: 'c', mealSen: 3 }]))).toEqual({ a: 5000000, b: 4999999, c: 0 });
    expect(asObject(splitByMeal(9999998, [{ key: 'a', mealSen: 999999999 }, { key: 'b', mealSen: 999999996 }]))).toEqual({ a: 4999999, b: 4999999 });
  });
  it('refuses a bill where every meal is zero, and an empty list', () => {
    expect(() => splitByMeal(1000, [{ key: 'a', mealSen: 0 }])).toThrow();
    expect(() => splitByMeal(1000, [])).toThrow();
  });
  it('always adds up to the total, never goes negative, and never charges a larger meal less', () => {
    let seed = 42;
    const random = (n: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed % n; };
    for (let run = 0; run < 2000; run++) {
      const people = Array.from({ length: 1 + random(12) }, (_, i) => ({ key: `p${i}`, mealSen: random(2_000_000) }));
      if (people.every(p => p.mealSen === 0)) people[0].mealSen = 1;
      const total = 1 + random(9_999_999);
      const shares = splitByMeal(total, people);
      expect(sum(shares)).toBe(total);
      for (const p of people) {
        expect(shares.get(p.key)).toBeGreaterThanOrEqual(0);
        for (const q of people) if (p.mealSen > q.mealSen) expect(shares.get(p.key)!).toBeGreaterThanOrEqual(shares.get(q.key)!);
      }
    }
  });
});

describe('splitEqually', () => {
  it('gives the spare sen to whoever is listed first', () =>
    expect(asObject(splitEqually(10000, ['a', 'b', 'c']))).toEqual({ a: 3334, b: 3333, c: 3333 }));
  it('always adds up to the total', () => {
    for (let n = 1; n <= 13; n++) for (const total of [1, 7, 100, 27550, 9_999_999])
      expect(sum(splitEqually(total, Array.from({ length: n }, (_, i) => `p${i}`)))).toBe(total);
  });
  it('refuses an empty list', () => expect(() => splitEqually(100, [])).toThrow());
});
