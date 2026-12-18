/**
 * Kabooom's people are in Malaysia: times are stored in UTC and always read and shown in Malaysian time,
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

/** Events can be planned up to five years ahead. */
export function isWithinFiveYears(at: Date, now: Date): boolean {
  const limit = new Date(now);
  limit.setUTCFullYear(limit.getUTCFullYear() + 5);
  return at.getTime() <= limit.getTime();
}

/** When an event happens, as stored (spec §6.4): its start, its end if it has one, and whether it has times at all. */
export interface EventWhen {
  /** The start date at the start time, or at midnight for an all-day event. */
  startsAt: Date;
  /** All day: the start of the last day, for an event over several days. With times: the end. Null without an end. */
  endsAt: Date | null;
  /** True when no start time was given. */
  allDay: boolean;
}

/** Whether two whens are the same moment, the same end and both all day or both timed. */
export function sameWhen(a: EventWhen, b: EventWhen): boolean {
  return a.startsAt.getTime() === b.startsAt.getTime() && (a.endsAt?.getTime() ?? null) === (b.endsAt?.getTime() ?? null) && a.allDay === b.allDay;
}

/** The event form's four When fields as typed; an empty field is ''. */
export interface WhenFields { startDate: string; startTime: string; endDate: string; endTime: string }
export type WhenErrors = Partial<Record<keyof WhenFields, string>>;

const DAY_MS = 24 * 60 * 60 * 1000;
const PICK_START_DATE = 'Pick a start date.';
const PICK_TIME = 'Pick a time, or leave it empty.';
const PICK_DATE = 'Pick a date, or leave it empty.';
const END_TIME_NEEDS_START = 'Add a start time, or leave the end time empty.';
const END_DATE_NEEDS_TIME = 'Add an end time, or leave the end date empty.';
const END_BEFORE_START = 'The end must be after the start.';
const TOO_FAR = "That's more than five years away.";

const isTime = (time: string) => parseMalaysiaDateTime('2000-01-01', time) !== null;
const fail = (errors: WhenErrors) => ({ ok: false, errors }) as const;

/**
 * Reads the When fields (spec §6.4). Leaving the times empty makes an all-day event; an end date equal to the
 * start date adds nothing; an end time earlier than the start time, with no end date, ends the next day.
 */
export function parseEventWhen(fields: WhenFields, now: Date): { ok: true; when: EventWhen } | { ok: false; errors: WhenErrors } {
  const [startDate, startTime, endDate, endTime] = [fields.startDate, fields.startTime, fields.endDate, fields.endTime].map(f => f.trim());
  const errors: WhenErrors = {};
  const startDay = parseMalaysiaDateTime(startDate, '00:00');
  if (!startDay) errors.startDate = PICK_START_DATE;
  if (startTime && !isTime(startTime)) errors.startTime = PICK_TIME;
  if (endDate && !parseMalaysiaDateTime(endDate, '00:00')) errors.endDate = PICK_DATE;
  if (endTime && !isTime(endTime)) errors.endTime = PICK_TIME;
  if (!startDay || Object.keys(errors).length > 0) return fail(errors);

  // The end's messages go beside End date when one was typed, else beside End time.
  const endField = endDate ? 'endDate' : 'endTime';
  let when: EventWhen;
  if (!startTime) {
    if (endTime) return fail({ endTime: END_TIME_NEEDS_START });
    const endsAt = endDate && endDate !== startDate ? parseMalaysiaDateTime(endDate, '00:00') : null;
    if (endsAt && endsAt < startDay) return fail({ endDate: END_BEFORE_START });
    when = { startsAt: startDay, endsAt, allDay: true };
  } else {
    const startsAt = parseMalaysiaDateTime(startDate, startTime)!;
    let endsAt: Date | null = null;
    if (!endTime) {
      if (endDate && endDate !== startDate) return fail({ endTime: END_DATE_NEEDS_TIME });
    } else {
      endsAt = parseMalaysiaDateTime(endDate || startDate, endTime)!;
      // "10:00 PM – 2:00 AM" is a late night, not a mistake.
      if (!endDate && endTime < startTime) endsAt = new Date(endsAt.getTime() + DAY_MS);
      if (endsAt <= startsAt) return fail({ [endField]: END_BEFORE_START });
    }
    when = { startsAt, endsAt, allDay: false };
  }

  const tooFar: WhenErrors = {};
  if (!isWithinFiveYears(when.startsAt, now)) tooFar.startDate = TOO_FAR;
  if (when.endsAt && !isWithinFiveYears(when.endsAt, now)) tooFar[endField] = TOO_FAR;
  return Object.keys(tooFar).length > 0 ? fail(tooFar) : { ok: true, when };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Whether `text` is a real calendar date written `YYYY-MM-DD`. */
export function isYmd(text: string): boolean {
  const found = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!found) return false;
  const [y, m, d] = [Number(found[1]), Number(found[2]), Number(found[3])];
  const at = new Date(Date.UTC(y, m - 1, d));
  return at.getUTCFullYear() === y && at.getUTCMonth() === m - 1 && at.getUTCDate() === d;
}

/** A date written `YYYY-MM-DD` as the app writes a day: "Fri, 5 Dec", with the year once it is not this year's. */
export function formatYmd(ymd: string, now = new Date()): string {
  const startsAt = parseMalaysiaDateTime(ymd, '00:00');
  return startsAt ? formatEventWhen({ startsAt, endsAt: null, allDay: true }, now) : ymd;
}

/** A moment's Malaysian date (`YYYY-MM-DD`), time (`HH:MM`) and year. */
function malaysian(at: Date): { date: string; time: string; year: number } {
  const local = new Date(at.getTime() + OFFSET_MS);
  const year = local.getUTCFullYear();
  return {
    date: `${year}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}`,
    time: `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`,
    year,
  };
}

/** The When fields that give back `when`, for the Edit event form. An end on the start's own day leaves End date empty. */
export function whenFields(when: EventWhen): WhenFields {
  const start = malaysian(when.startsAt);
  const end = when.endsAt ? malaysian(when.endsAt) : null;
  return {
    startDate: start.date,
    startTime: when.allDay ? '' : start.time,
    endDate: end && end.date !== start.date ? end.date : '',
    endTime: end && !when.allDay ? end.time : '',
  };
}

const dayFormat = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const timeFormat = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, hour: 'numeric', minute: '2-digit', hour12: true });
const partsOf = (format: Intl.DateTimeFormat, at: Date) => Object.fromEntries(format.formatToParts(at).map(p => [p.type, p.value]));

/** "Sat, 5 Dec", with the year added when it isn't `thisYear`. */
function dayText(at: Date, thisYear: number): string {
  const parts = partsOf(dayFormat, at);
  const day = `${parts.weekday}, ${parts.day} ${parts.month}`;
  return Number(parts.year) === thisYear ? day : `${day} ${parts.year}`;
}

/**
 * An event's date as its ticket stub shows it, in Malaysian time: the weekday, the day and the month, with the year only when it
 * isn't `now`'s (so "Feb 2027" is how a date in another year reads).
 */
export function stubDate(at: Date, now = new Date()): { weekday: string; day: string; month: string } {
  const parts = partsOf(dayFormat, at);
  const month = Number(parts.year) === malaysian(now).year ? parts.month : `${parts.month} ${parts.year}`;
  return { weekday: parts.weekday, day: parts.day, month };
}

/** "7:00 PM". */
function timeText(at: Date): string {
  const parts = partsOf(timeFormat, at);
  return `${parts.hour}:${parts.minute} ${parts.dayPeriod.toUpperCase()}`;
}

/** A moment's time of day in Malaysia, as Kabooom writes it: "3:05 PM". */
export function formatTime(at: Date): string {
  return timeText(at);
}

/**
 * How an event's time is written everywhere (spec §6.4), in Malaysian time: "Sat, 5 Dec",
 * "Fri, 4 Dec – Sun, 6 Dec", "Sat, 5 Dec · 7:00 PM", "Sat, 5 Dec · 7:00 PM – 10:00 PM" or
 * "Fri, 4 Dec, 7:00 PM – Sun, 6 Dec, 11:00 AM". A date outside `now`'s year carries its year.
 */
export function formatEventWhen(when: EventWhen, now = new Date()): string {
  const thisYear = malaysian(now).year;
  const start = dayText(when.startsAt, thisYear);
  if (when.allDay) return when.endsAt ? `${start} – ${dayText(when.endsAt, thisYear)}` : start;
  if (!when.endsAt) return `${start} · ${timeText(when.startsAt)}`;
  if (malaysian(when.startsAt).date === malaysian(when.endsAt).date) return `${start} · ${timeText(when.startsAt)} – ${timeText(when.endsAt)}`;
  return `${start}, ${timeText(when.startsAt)} – ${dayText(when.endsAt, thisYear)}, ${timeText(when.endsAt)}`;
}

/** Whether an event is over: its end (or its start, when it has none) is before today began in Malaysia. */
export function isPastEvent(when: Pick<EventWhen, 'startsAt' | 'endsAt'>, now: Date): boolean {
  return (when.endsAt ?? when.startsAt).getTime() < startOfMalaysiaDay(now).getTime();
}

/** Whether an event has started and isn't over yet (spec §6.1): a trip in its second day, or tonight's dinner once it begins. */
export function isHappeningNow(when: Pick<EventWhen, 'startsAt' | 'endsAt'>, now: Date): boolean {
  return when.startsAt.getTime() <= now.getTime() && !isPastEvent(when, now);
}

/**
 * How soon an event is, for the tag on its tile, in Malaysian calendar days rather than 24-hour gaps (at 11:59 PM, an event at
 * 12:30 AM is "Tomorrow"): "Today" for later today, "Tomorrow", or "In 3 days", up to six days ahead. Null once it has started
 * (its tile says "Happening now" until it is over), and from a week away, when the date on the ticket is enough.
 */
export function soonLabel(when: Pick<EventWhen, 'startsAt'>, now: Date): string | null {
  if (when.startsAt.getTime() <= now.getTime()) return null;
  // Both are midnights in Malaysia, which has no daylight saving, so the gap is a whole number of days.
  const days = Math.round((startOfMalaysiaDay(when.startsAt).getTime() - startOfMalaysiaDay(now).getTime()) / DAY_MS);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return days < 7 ? `In ${days} days` : null;
}

/** An event's time as written everywhere, or "Date to be decided" while its date vote is open (spec §6.3). */
export function eventWhenText(when: EventWhen & { dateVoteOpen?: boolean }, now?: Date): string {
  return when.dateVoteOpen ? 'Date to be decided' : formatEventWhen(when, now);
}
