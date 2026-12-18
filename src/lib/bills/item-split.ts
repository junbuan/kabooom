import { RINGGIT, currencyOf, parseMinor } from '../currency';

/**
 * Splitting a bill by item (Spec §3.2, §5). A bill lists what was ordered; each person ticks what they had; a dish several
 * people had is divided among them. What comes out is each person's meal, which goes through the approvals and the split
 * of spec §7 like any meal. Nothing here imports `astro:*` or the database, so it can be unit-tested.
 *
 * Amounts are whole smallest units of the bill's currency, as meals are.
 */

/** The most items a bill may list, and the longest name an item may have. */
export const MAX_ITEMS = 60;
export const MAX_ITEM_NAME = 60;

/**
 * One dish divided among those who had it, to the unit. Each gets the whole unit below an equal share, and the spare units
 * go one each to the first in `keys`, which are in bill order (the organiser first, then members as they were invited, then
 * people not on Kabooom): the rule an equal split uses. Someone listed twice counts once. The portions add up to the price.
 */
export function itemPortions(amountMinor: number, keys: readonly string[]): Map<string, number> {
  const people = [...new Set(keys)];
  const portions = new Map<string, number>();
  if (people.length === 0) return portions;
  const each = Math.floor(amountMinor / people.length);
  let spare = amountMinor - each * people.length;
  for (const key of people) {
    portions.set(key, each + (spare > 0 ? 1 : 0));
    if (spare > 0) spare -= 1;
  }
  return portions;
}

/**
 * Each person's meal: the sum of their portion of every item they ticked. `claims` says who ticked each item, by item id, in
 * bill order. An item nobody ticked, or one not on the list, adds to nobody's meal; someone who ticked nothing isn't in the
 * result. The meals add up to exactly the items that were ticked.
 */
export function mealsFromItems(
  items: readonly { id: string; amountMinor: number }[],
  claims: ReadonlyMap<string, readonly string[]>,
): Map<string, number> {
  const meals = new Map<string, number>();
  for (const item of items) {
    for (const [key, portion] of itemPortions(item.amountMinor, claims.get(item.id) ?? [])) {
      meals.set(key, (meals.get(key) ?? 0) + portion);
    }
  }
  return meals;
}

export interface ItemInput { name: string; amountMinor: number }

/** An item's name as kept: its words with single spaces between them. */
export const cleanItemName = (name: string): string => name.trim().replace(/\s+/g, ' ');

/** A line cut short enough to name in a message. */
const shown = (line: string) => (line.length > 30 ? `${line.slice(0, 29)}…` : line);

/**
 * Reads items typed or pasted one to a line: the name, then the price, which is the last thing on the line and may have the
 * bill's currency before or after it ("RM 38.00", "38.00 RM", "CHF 24.50") and a colon or dash before it. Blank lines are
 * left out. If any line can't be read nothing is returned but a message naming the first, so a half-read list is never saved.
 */
export function parseItemLines(text: string, currency: string): { items: ItemInput[] } | { error: string } {
  // Receipts print ringgit as RM; a bill in another currency is read in its own code.
  const unit = new RegExp(`^(?:${currency === RINGGIT ? 'rm|myr' : currency})$`, 'i');
  const items: ItemInput[] = [];
  const lines = text.split(/\r\n|\r|\n/).map(line => line.trim()).filter(line => line !== '');
  for (const [index, line] of lines.entries()) {
    const at = `Line ${index + 1}`;
    const words = line.split(/\s+/);
    let end = words.length;
    // A currency after the price ("28.50 RM").
    if (end > 1 && unit.test(words[end - 1])) end -= 1;
    const price = parseMinor(words[end - 1], currency);
    if (price === null) {
      // A currency with no cents asks for a whole amount.
      const whole = currencyOf(currency)?.decimals === 0;
      return { error: `${at} ("${shown(line)}") needs ${whole ? 'a whole amount' : 'a price'} at the end, like ${whole ? '1,200' : '12.50'}.` };
    }
    // A currency before it ("RM 38.00"), and a colon or dash between the name and the price.
    let nameEnd = end - 1;
    if (nameEnd > 0 && unit.test(words[nameEnd - 1])) nameEnd -= 1;
    const name = cleanItemName(words.slice(0, nameEnd).join(' ').replace(/[\s:–—-]+$/, ''));
    if (price === 0) return { error: `${at} ("${shown(line)}") has a price of nothing. Leave it out, or give it one.` };
    if (name === '') return { error: `${at} ("${shown(line)}") needs what it was before the price.` };
    if (name.length > MAX_ITEM_NAME) return { error: `${at} has a name over ${MAX_ITEM_NAME} characters.` };
    items.push({ name, amountMinor: price });
  }
  return { items };
}
