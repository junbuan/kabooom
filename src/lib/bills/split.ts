/**
 * Splitting a bill exactly to the sen (spec §7). People are given in bill order, which settles ties.
 *
 * By meal, each person's exact share is total × meal / (sum of meals): what's left over after the meals
 * (service charge, tax, rounding, or a discount when negative) is shared in proportion to what each ate.
 * Shares are rounded with the largest-remainder method so they always add up to the total:
 * everyone gets the whole sen below their exact share, and the sen still missing go one each to the
 * largest remainders; ties go to the larger meal, then to whoever is listed first.
 *
 * Integers only: total × meal is at most 10^14, which a double holds exactly.
 */
export function splitByMeal(totalSen: number, people: { key: string; mealSen: number }[]): Map<string, number> {
  if (people.length === 0) throw new Error('Nobody to split the bill between.');
  const meals = people.reduce((sum, p) => sum + p.mealSen, 0);
  if (meals <= 0) throw new Error('Every meal is zero, so there is nothing to split by.');

  const parts = people.map((p, index) => {
    const product = totalSen * p.mealSen;
    const remainder = product % meals;
    return { key: p.key, meal: p.mealSen, index, share: (product - remainder) / meals, remainder };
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
