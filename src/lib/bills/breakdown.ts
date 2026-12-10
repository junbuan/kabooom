import { RINGGIT, scaleSen } from '../currency';
import { splitByMeal } from './split';

/**
 * What a share is made of, when the receipt's service charge and tax are known: "meal RM 40.00 + service charge RM 4.00 + tax RM 2.64".
 * Nothing here changes what anyone owes. The shares are worked out as before (split.ts), and this only says, to the sen, how each one
 * comes to what it is, so a friend can see why RM 40.00 of food is RM 46.64 to pay. Everything is whole ringgit sen.
 */

export interface ShareParts {
  /** What the person ate (by meal), or their equal part of the food (equally). */
  meal: number;
  service: number;
  tax: number;
  /** What is left of the share: the receipt's rounding in the usual case. */
  other: number;
}

/** Shares `amount` between `weights`, to the sen, the biggest weights first to get any spare one. Zero weights get nothing. */
export function allocate(amount: number, weights: readonly number[]): number[] {
  const keyed = weights.map((mealSen, i) => ({ key: String(i), mealSen }));
  return [...splitByMeal(amount, keyed).values()];
}

/**
 * How one person's share comes about, or null when it can't be said honestly: no service charge or tax is known, or what the
 * meals leave over (`totalSen - mealsSumSen`) doesn't add up to something to explain. By meal, the person's meal is theirs to
 * the sen and the rest of their share is spread over the service charge, the tax and what is left, in the proportions of the
 * receipt; the parts always add up to the share. Equally, the share is spread over the food, the service charge and the tax.
 * Meals that come to more than the receipt's food scale the service charge and tax down to fit, like a discount.
 */
export function shareParts(input: {
  splitMode: 'by_meal' | 'equal';
  shareSen: number;
  /** By meal: this person's meal, and every meal on the bill added up. */
  mealSen: number | null;
  mealsSumSen: number;
  totalSen: number;
  serviceSen: number;
  taxSen: number;
}): ShareParts | null {
  const { splitMode, shareSen, mealSen, mealsSumSen, totalSen, serviceSen, taxSen } = input;
  if (serviceSen + taxSen <= 0 || shareSen < 0) return null;
  if (splitMode === 'equal') {
    const [meal, service, tax] = allocate(shareSen, [Math.max(totalSen - serviceSen - taxSen, 0), serviceSen, taxSen]);
    return { meal, service, tax, other: 0 };
  }
  if (mealSen === null) return null;
  const rest = shareSen - mealSen;
  const left = totalSen - mealsSumSen;
  if (rest < 0 || left <= 0) return null;
  const [service, tax, other] = allocate(rest, [serviceSen, taxSen, Math.max(left - serviceSen - taxSen, 0)]);
  return { meal: mealSen, service, tax, other };
}

/** What the receipt leaves over once the meals, service charge and tax are taken off: its rounding, or something else when it's large. */
export function leftoverLabel(input: { totalSen: number; mealsSumSen: number; serviceSen: number; taxSen: number }): 'rounding' | 'other charges' {
  const leftover = Math.abs(input.totalSen - input.mealsSumSen - input.serviceSen - input.taxSen);
  return leftover <= 100 ? 'rounding' : 'other charges';
}

/**
 * About what someone's share will be, from their meal alone, before the bill closes: their meal over the receipt's food (its total less
 * the service charge and tax), times the total, in ringgit sen. It is the share once everyone's meals add up to the receipt's food, and
 * "about" until then. `mealMinor` and `ownTotalMinor` are in the bill's currency; `totalSen` is its ringgit total. Null when the
 * receipt has no service charge or tax to add, or no food to speak of.
 */
export function estimateShare(input: { mealMinor: number; ownTotalMinor: number; serviceMinor: number; taxMinor: number; totalSen: number }): number | null {
  const food = input.ownTotalMinor - input.serviceMinor - input.taxMinor;
  if (input.serviceMinor + input.taxMinor <= 0 || food <= 0 || input.mealMinor <= 0) return null;
  return Math.min(scaleSen(input.mealMinor, food, input.totalSen), input.totalSen);
}

/**
 * How every share of a bill comes about, for a bill in ringgit whose receipt listed a service charge or tax: each person's parts by
 * their key, and what the sen left over are called. `people` are exactly those with a share. Empty for any other bill, and for a
 * person whose share can't be explained (see `shareParts`).
 */
export function breakdownShares(
  bill: { splitMode: 'by_meal' | 'equal'; totalSen: number; currency: string; serviceMinor: number | null; taxMinor: number | null },
  people: readonly { key: string; mealSen: number | null; shareSen: number }[],
): { parts: Map<string, ShareParts>; leftover: 'rounding' | 'other charges' } {
  const parts = new Map<string, ShareParts>();
  const serviceSen = bill.serviceMinor ?? 0;
  const taxSen = bill.taxMinor ?? 0;
  const mealsSumSen = bill.splitMode === 'by_meal' ? people.reduce((sum, person) => sum + (person.mealSen ?? 0), 0) : bill.totalSen - serviceSen - taxSen;
  if (bill.currency === RINGGIT && serviceSen + taxSen > 0) {
    for (const person of people) {
      const found = shareParts({ splitMode: bill.splitMode, shareSen: person.shareSen, mealSen: person.mealSen, mealsSumSen, totalSen: bill.totalSen, serviceSen, taxSen });
      if (found) parts.set(person.key, found);
    }
  }
  return { parts, leftover: leftoverLabel({ totalSen: bill.totalSen, mealsSumSen, serviceSen, taxSen }) };
}
