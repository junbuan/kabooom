/**
 * Long lists (review #15): the first people show at once, and the rest wait behind "Show N more". Nothing here imports
 * `astro:*`, so it can be unit-tested.
 */

/** How many people a long list shows before the rest are folded away. */
export const LIST_SHOWN = 10;

/**
 * Splits a list into what shows at once and what waits behind "Show N more". A list only a little over the limit shows in
 * full: folding away one or two names would save no room, and "Show 1 more" is a button for nothing. So whatever is folded is
 * always at least `slack + 1` long.
 */
export function collapseList<T>(items: readonly T[], shown = LIST_SHOWN, slack = 2): { visible: T[]; more: T[] } {
  if (items.length <= shown + slack) return { visible: [...items], more: [] };
  return { visible: items.slice(0, shown), more: items.slice(shown) };
}
