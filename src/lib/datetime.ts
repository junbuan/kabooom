/**
 * Kaboom's people are in Malaysia: times are stored in UTC and always read and shown in Malaysian time,
 * which is UTC+8 all year (no daylight saving).
 */
const OFFSET_MS = 8 * 60 * 60 * 1000;
const ZONE = 'Asia/Kuala_Lumpur';

/** Reads a date (`YYYY-MM-DD`) and time (`HH:MM`) as Malaysian time. Null for anything that isn't a real moment. */
export function parseMalaysiaDateTime(date: string, time: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!d || !t) return null;
  const [year, month, day, hour, minute] = [d[1], d[2], d[3], t[1], t[2]].map(Number);
  if (hour > 23 || minute > 59) return null;
  const utc = Date.UTC(year, month - 1, day, hour, minute) - OFFSET_MS;
  // Date.UTC rolls 30 February over into March; refuse instead.
  const check = new Date(utc + OFFSET_MS);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return new Date(utc);
}

/** Midnight in Malaysia at the start of the day `now` falls on. */
export function startOfMalaysiaDay(now: Date): Date {
  const local = new Date(now.getTime() + OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - OFFSET_MS);
}

const formatter = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

/** "Sat, 31 Oct · 7:00 PM", in Malaysian time. */
export function formatEventTime(at: Date): string {
  const parts = Object.fromEntries(formatter.formatToParts(at).map(p => [p.type, p.value]));
  return `${parts.weekday}, ${parts.day} ${parts.month} · ${parts.hour}:${parts.minute} ${parts.dayPeriod.toUpperCase()}`;
}

/** Events can be planned up to five years ahead. */
export function isWithinFiveYears(at: Date, now: Date): boolean {
  const limit = new Date(now);
  limit.setUTCFullYear(limit.getUTCFullYear() + 5);
  return at.getTime() <= limit.getTime();
}
