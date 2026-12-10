import { describe, it, expect } from 'vitest';
import { allocate, breakdownShares, estimateShare, leftoverLabel, shareParts } from '../../src/lib/bills/breakdown';
import { splitByMeal, splitEqually } from '../../src/lib/bills/split';

/** How a share is made up from the receipt's service charge and tax: it never changes a share, and always adds up to it. */

const sum = (parts: { meal: number; service: number; tax: number; other: number }) => parts.meal + parts.service + parts.tax + parts.other;

describe('allocate', () => {
  it('splits an amount to the sen, the spare ones going to the biggest weights', () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(7, [10, 30])).toEqual([2, 5]);
    expect(allocate(0, [3, 4])).toEqual([0, 0]);
  });
  it('gives a zero weight nothing', () => expect(allocate(264, [0, 240, 0])).toEqual([0, 264, 0]));
});

describe('shareParts, by meal', () => {
  // RM 100.00 of food, 10% service charge, 6% tax on both: RM 116.60. Rounded to RM 116.60.
  const total = 11660;
  const common = { splitMode: 'by_meal' as const, totalSen: total, serviceSen: 1000, taxSen: 660, mealsSumSen: 10000 };

  it('says a RM 40.00 meal comes to RM 46.64 as 40.00 + 4.00 + 2.64', () => {
    const shares = splitByMeal(total, [{ key: 'a', mealSen: 4000 }, { key: 'b', mealSen: 6000 }]);
    expect(shares.get('a')).toBe(4664);
    expect(shareParts({ ...common, shareSen: 4664, mealSen: 4000 })).toEqual({ meal: 4000, service: 400, tax: 264, other: 0 });
    expect(shareParts({ ...common, shareSen: 6996, mealSen: 6000 })).toEqual({ meal: 6000, service: 600, tax: 396, other: 0 });
  });

  it('always adds up to the share, whatever the numbers, to the sen', () => {
    const meals = [3333, 4567, 1999, 101, 5000];
    const mealsSumSen = meals.reduce((a, b) => a + b, 0);
    for (const total of [16000, 15999, 16001, 17777]) {
      const shares = splitByMeal(total, meals.map((mealSen, i) => ({ key: String(i), mealSen })));
      for (const [i, mealSen] of meals.entries()) {
        const parts = shareParts({ splitMode: 'by_meal', shareSen: shares.get(String(i))!, mealSen, mealsSumSen, totalSen: total, serviceSen: 1100, taxSen: 700 });
        expect(parts, `${total} #${i}`).not.toBeNull();
        expect(sum(parts!), `${total} #${i}`).toBe(shares.get(String(i)));
        expect(parts!.meal).toBe(mealSen);
        expect(Object.values(parts!).every(part => part >= 0)).toBe(true);
      }
    }
  });

  it("keeps the receipt's rounding apart from the service charge and tax", () => {
    // RM 100.00 of food + 10.00 + 6.60 = 116.60, but the receipt rounded it up to 116.65.
    const shares = splitByMeal(11665, [{ key: 'a', mealSen: 4000 }, { key: 'b', mealSen: 6000 }]);
    const a = shareParts({ ...common, totalSen: 11665, shareSen: shares.get('a')!, mealSen: 4000 })!;
    expect(sum(a)).toBe(shares.get('a'));
    expect(a.service).toBeGreaterThan(0);
    expect(a.other).toBeGreaterThanOrEqual(0);
    expect(a.other).toBeLessThanOrEqual(2);
    expect(leftoverLabel({ ...common, totalSen: 11665 })).toBe('rounding');
  });

  it('works with only a service charge, or only tax', () => {
    expect(shareParts({ ...common, serviceSen: 1000, taxSen: 0, totalSen: 11000, shareSen: 4400, mealSen: 4000 })).toEqual({ meal: 4000, service: 400, tax: 0, other: 0 });
    expect(shareParts({ ...common, serviceSen: 0, taxSen: 600, totalSen: 10600, shareSen: 4240, mealSen: 4000 })).toEqual({ meal: 4000, service: 0, tax: 240, other: 0 });
  });

  it('scales the service charge and tax down when the meals come to more than the food', () => {
    // Meals of RM 105.00 against a RM 116.60 bill: only RM 11.60 is left for RM 16.60 of service charge and tax.
    const shares = splitByMeal(11660, [{ key: 'a', mealSen: 5000 }, { key: 'b', mealSen: 5500 }]);
    const a = shareParts({ ...common, mealsSumSen: 10500, shareSen: shares.get('a')!, mealSen: 5000 })!;
    expect(sum(a)).toBe(shares.get('a'));
    expect(a.other).toBe(0);
    expect(a.service + a.tax).toBe(shares.get('a')! - 5000);
    expect(a.service).toBeGreaterThan(a.tax);
  });

  it('says nothing when there is no service charge or tax, or nothing is left over, or the share is below the meal', () => {
    expect(shareParts({ ...common, serviceSen: 0, taxSen: 0, shareSen: 4664, mealSen: 4000 })).toBeNull();
    expect(shareParts({ ...common, totalSen: 9000, shareSen: 3600, mealSen: 4000 })).toBeNull();
    expect(shareParts({ ...common, shareSen: 3900, mealSen: 4000 })).toBeNull();
    expect(shareParts({ ...common, shareSen: 4664, mealSen: null })).toBeNull();
  });
});

describe('shareParts, equally', () => {
  it("spreads each equal share over the food, the service charge and the tax, and adds up to it", () => {
    const total = 11660;
    const shares = splitEqually(total, ['a', 'b', 'c']);
    for (const key of ['a', 'b', 'c']) {
      const parts = shareParts({ splitMode: 'equal', shareSen: shares.get(key)!, mealSen: null, mealsSumSen: 0, totalSen: total, serviceSen: 1000, taxSen: 660 })!;
      expect(sum(parts)).toBe(shares.get(key));
      expect(parts.other).toBe(0);
      expect(parts.meal).toBeGreaterThan(parts.service);
    }
  });
});

describe('leftoverLabel', () => {
  it('calls a few sen rounding, and anything bigger something else', () => {
    expect(leftoverLabel({ totalSen: 11660, mealsSumSen: 10000, serviceSen: 1000, taxSen: 660 })).toBe('rounding');
    expect(leftoverLabel({ totalSen: 11665, mealsSumSen: 10000, serviceSen: 1000, taxSen: 660 })).toBe('rounding');
    expect(leftoverLabel({ totalSen: 12900, mealsSumSen: 10000, serviceSen: 1000, taxSen: 660 })).toBe('other charges');
  });
});

describe('estimateShare', () => {
  it('says about what a RM 40.00 meal comes to with its share of the service charge and tax', () => {
    // RM 100.00 of food, RM 10.00 service charge and RM 6.60 tax: RM 116.60.
    expect(estimateShare({ mealMinor: 4000, ownTotalMinor: 11660, serviceMinor: 1000, taxMinor: 660, totalSen: 11660 })).toBe(4664);
  });
  it('works in the bill\'s own currency, to ringgit', () => {
    // CHF 100.00 of food and CHF 10.00 service charge: CHF 110.00, which is RM 539.51 at the day's rate.
    expect(estimateShare({ mealMinor: 2000, ownTotalMinor: 11000, serviceMinor: 1000, taxMinor: 0, totalSen: 53951 })).toBe(10790);
  });
  it('says nothing without a service charge or tax, or when there is no food, or no meal', () => {
    expect(estimateShare({ mealMinor: 4000, ownTotalMinor: 11660, serviceMinor: 0, taxMinor: 0, totalSen: 11660 })).toBeNull();
    expect(estimateShare({ mealMinor: 4000, ownTotalMinor: 1000, serviceMinor: 1000, taxMinor: 0, totalSen: 1000 })).toBeNull();
    expect(estimateShare({ mealMinor: 0, ownTotalMinor: 11660, serviceMinor: 1000, taxMinor: 660, totalSen: 11660 })).toBeNull();
  });
  it('never goes above the bill', () => {
    expect(estimateShare({ mealMinor: 90000, ownTotalMinor: 11660, serviceMinor: 1000, taxMinor: 660, totalSen: 11660 })).toBe(11660);
  });
});

describe('breakdownShares', () => {
  const bill = { splitMode: 'by_meal' as const, totalSen: 11660, currency: 'MYR', serviceMinor: 1000, taxMinor: 660 };
  const people = [{ key: 'a', mealSen: 5000, shareSen: 5830 }, { key: 'b', mealSen: 3000, shareSen: 3498 }, { key: 'c', mealSen: 2000, shareSen: 2332 }];

  it('explains every person on a ringgit bill with a service charge or tax', () => {
    const { parts, leftover } = breakdownShares(bill, people);
    expect([...parts.keys()]).toEqual(['a', 'b', 'c']);
    expect(parts.get('b')).toEqual({ meal: 3000, service: 300, tax: 198, other: 0 });
    expect(leftover).toBe('rounding');
  });
  it('explains nobody when the receipt listed neither, or the bill is in another currency', () => {
    expect(breakdownShares({ ...bill, serviceMinor: null, taxMinor: null }, people).parts.size).toBe(0);
    expect(breakdownShares({ ...bill, currency: 'CHF' }, people).parts.size).toBe(0);
  });
  it('skips someone whose share cannot be explained, and explains the rest', () => {
    const { parts } = breakdownShares(bill, [...people.slice(0, 2), { key: 'c', mealSen: 2000, shareSen: 1500 }]);
    expect([...parts.keys()]).toEqual(['a', 'b']);
  });
});

