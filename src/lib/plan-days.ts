import { isYmd } from './datetime';

/**
 * A day-by-day scaffold for a trip's plan: when an event runs over several days, the plan box can start with a heading for each,
 * "Day 1 · Fri, 4 Dec", for the organiser to fill in. Pure words, so the page's script and the tests share it. The script sends all that
 * is imported here to the browser: nothing that knows the database (tests/unit/client-bundle.test.ts).
 */

/** The most days a scaffold is offered for: past a fortnight it is a different kind of plan. */
export const MAX_PLAN_DAYS = 14;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const DAY_MS = 24 * 60 * 60 * 1000;

/** "Day 1 · Fri, 4 Dec" for each day from `startDate` to `endDate` (`YYYY-MM-DD`), or null unless that is two to fourteen days. */
export function dayHeadings(startDate: string, endDate: string): string[] | null {
  if (!isYmd(startDate) || !isYmd(endDate)) return null;
  const [y, m, d] = startDate.split('-').map(Number);
  const first = Date.UTC(y, m - 1, d);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const days = Math.round((Date.UTC(ey, em - 1, ed) - first) / DAY_MS) + 1;
  if (days < 2 || days > MAX_PLAN_DAYS) return null;
  return Array.from({ length: days }, (_, i) => {
    const at = new Date(first + i * DAY_MS);
    return `Day ${i + 1} · ${WEEKDAYS[at.getUTCDay()]}, ${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]}`;
  });
}

/** Whether the plan already has day headings, so the offer is not made twice. */
export const hasDayHeadings = (plan: string): boolean => /^Day 1\b/m.test(plan);

/** The plan with a heading for each day after what is already there, a blank line between each, ready to be typed under. */
export function planWithDays(plan: string, headings: readonly string[]): string {
  const scaffold = headings.join('\n\n');
  const written = plan.replace(/\s+$/, '');
  return written === '' ? `${scaffold}\n` : `${written}\n\n${scaffold}\n`;
}
