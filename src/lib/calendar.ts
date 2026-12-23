/**
 * An event as a calendar file (review suggestion 6), for a member to add to their phone's or computer's calendar. Plain
 * iCalendar: CRLF line ends, lines folded at 75 bytes, text escaped, times in UTC. Nothing here reads the database.
 */

export interface CalendarEvent {
  id: string;
  title: string;
  place: string;
  plan: string;
  startsAt: Date;
  /** The end; for an all-day event, the start of its last day (Phase 1 §6.4). Null: no end. */
  endsAt: Date | null;
  allDay: boolean;
  /** The site's address without a trailing slash: the event's link goes in the description. */
  baseUrl: string;
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MALAYSIA_MS = 8 * HOUR_MS;

/** 20261205T110000Z */
const utc = (date: Date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
/** 20261205: the day, by the Malaysian calendar. */
const day = (date: Date) => new Date(date.getTime() + MALAYSIA_MS).toISOString().slice(0, 10).replace(/-/g, '');

/** Backslash, semicolon and comma are escaped, and a line break (of any kind) is written as `\n`. */
const text = (value: string) => value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');

const encoder = new TextEncoder();

/** One logical line as physical lines of at most 75 bytes, each after the first starting with a space, never splitting a character. */
function fold(line: string): string[] {
  const physical: string[] = [];
  let current = '';
  let bytes = 0;
  // The first line may hold 75 bytes; each continuation has its space, so 74 more.
  let limit = 75;
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (bytes + size > limit) {
      physical.push(current);
      current = ' ';
      bytes = 1;
      limit = 75;
    }
    current += character;
    bytes += size;
  }
  physical.push(current);
  return physical;
}

/**
 * A link that opens Google Calendar with the event filled in, for someone who uses it rather than a calendar file: the title, when
 * (a day, or a time to a time, in Malaysian time), the place, and the plan with a link back. Nothing is sent until it is opened,
 * and nothing is added until the person saves it there.
 */
export function googleCalendarLink(event: CalendarEvent): string {
  const link = `${event.baseUrl}/events/${event.id}`;
  const plan = event.plan.trim();
  const dates = event.allDay
    ? `${day(event.startsAt)}/${day(new Date((event.endsAt ?? event.startsAt).getTime() + DAY_MS))}`
    : `${utc(event.startsAt)}/${utc(event.endsAt ?? new Date(event.startsAt.getTime() + HOUR_MS))}`;
  const query = new URLSearchParams({
    action: 'TEMPLATE', text: event.title, dates, details: plan ? `${plan}\n\n${link}` : link, location: event.place, ctz: 'Asia/Kuala_Lumpur',
  });
  return `https://calendar.google.com/calendar/render?${query.toString()}`;
}

/** The calendar file for one event: its title, place and plan, a link back to it, and when it is. */
export function eventCalendar(event: CalendarEvent, now: Date): string {
  const link = `${event.baseUrl}/events/${event.id}`;
  const host = new URL(event.baseUrl).host;
  const when = event.allDay
    ? [
      `DTSTART;VALUE=DATE:${day(event.startsAt)}`,
      // The end of an all-day event is the day after its last day.
      `DTEND;VALUE=DATE:${day(new Date((event.endsAt ?? event.startsAt).getTime() + DAY_MS))}`,
    ]
    : [`DTSTART:${utc(event.startsAt)}`, `DTEND:${utc(event.endsAt ?? new Date(event.startsAt.getTime() + HOUR_MS))}`];
  const plan = event.plan.trim();
  const logical = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Kabooom//Events//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${event.id}@${host}`,
    `DTSTAMP:${utc(now)}`,
    `SUMMARY:${text(event.title)}`,
    `LOCATION:${text(event.place)}`,
    `DESCRIPTION:${text(plan ? `${plan}\n\n${link}` : link)}`,
    `URL:${link}`,
    ...when,
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return logical.flatMap(fold).join('\r\n') + '\r\n';
}

/** A file name for the download: the title in lowercase letters and digits joined by hyphens, at most 40 of them, or `event`. */
export function calendarFileName(title: string): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '');
  return `${slug || 'event'}.ics`;
}
