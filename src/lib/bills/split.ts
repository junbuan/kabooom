/**
 * Splitting a bill exactly to the sen (spec §7). People are given in bill order, which settles ties.
 *
 * By meal, each person's exact share is total × meal / (sum of meals): what's left over after the meals
 * (service charge, tax, rounding, or a discount when negative) is shared in proportion to what each ate.
 * Shares are rounded with the largest-remainder method so they always add up to the total:
 * everyone gets the whole sen below their exact share, and the sen still missing go one each to the
 * largest remainders; ties go to the larger meal, then to whoever is listed first.
 *
 * Integers only. A meal on a bill in another currency can be up to 999,999,999 and a total up to 9,999,999 sen, so
 * total × meal can pass what a double holds exactly (2^53): the product and its remainder are worked out as BigInt.
 * Everything that comes back out (each share is at most the total, each remainder less than the sum of the meals) is
 * small enough for a number.
 */
export function splitByMeal(totalSen: number, people: { key: string; mealSen: number }[]): Map<string, number> {
  if (people.length === 0) throw new Error('Nobody to split the bill between.');
  const meals = people.reduce((sum, p) => sum + p.mealSen, 0);
  if (meals <= 0) throw new Error('Every meal is zero, so there is nothing to split by.');

  const divisor = BigInt(meals);
  const parts = people.map((p, index) => {
    const product = BigInt(totalSen) * BigInt(p.mealSen);
    const remainder = product % divisor;
    return { key: p.key, meal: p.mealSen, index, share: Number((product - remainder) / divisor), remainder: Number(remainder) };
  });
  let spare = totalSen - parts.reduce((sum, p) => sum + p.share, 0);
  [...parts]
    .sort((a, b) => b.remainder - a.remainder || b.meal - a.meal || a.index - b.index)
    .forEach(p => {
      if (spare > 0) {
        p.share += 1;
        spare -= 1;
      }
    });
  return new Map(parts.map(p => [p.key, p.share]));
}

/** Splits a total equally; the spare sen go to whoever is listed first. */
export function splitEqually(totalSen: number, keys: string[]): Map<string, number> {
  return splitByMeal(totalSen, keys.map(key => ({ key, mealSen: 1 })));
}
