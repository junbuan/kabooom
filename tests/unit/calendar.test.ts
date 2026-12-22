import { describe, expect, it } from 'vitest';
import { calendarFileName, eventCalendar, googleCalendarLink } from '../../src/lib/calendar';
import { appleMapsLink, googleMapsLink, wazeLink } from '../../src/lib/places';

/** The calendar file an event offers its members (review suggestion 6). */

const NOW = new Date('2026-12-08T04:00:00Z');
const base = { id: 'ev1abc', title: 'Steamboat Night', place: 'Haidilao SS15', plan: '', baseUrl: 'https://kabooom.example' };
/** The file's lines, unfolded. */
const lines = (ics: string) => ics.replace(/\r\n[ \t]/g, '').split('\r\n');
const line = (ics: string, name: string) => lines(ics).find(l => l.startsWith(name));

describe('eventCalendar', () => {
  it('writes a dinner with a start and an end in UTC', () => {
    // 7 PM to 10 PM on 5 December 2026, Malaysian time.
    const ics = eventCalendar({ ...base, startsAt: new Date('2026-12-05T11:00:00Z'), endsAt: new Date('2026-12-05T14:00:00Z'), allDay: false }, NOW);
    expect(lines(ics)).toEqual([
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Kabooom//Events//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'BEGIN:VEVENT', 'UID:ev1abc@kabooom.example', 'DTSTAMP:20261208T040000Z', 'SUMMARY:Steamboat Night', 'LOCATION:Haidilao SS15',
      'DESCRIPTION:https://kabooom.example/events/ev1abc', 'URL:https://kabooom.example/events/ev1abc',
      'DTSTART:20261205T110000Z', 'DTEND:20261205T140000Z',
      'END:VEVENT', 'END:VCALENDAR', '',
    ]);
  });

  it('gives a dinner with no end one hour', () => {
    const ics = eventCalendar({ ...base, startsAt: new Date('2026-12-05T11:00:00Z'), endsAt: null, allDay: false }, NOW);
    expect(line(ics, 'DTSTART')).toBe('DTSTART:20261205T110000Z');
    expect(line(ics, 'DTEND')).toBe('DTEND:20261205T120000Z');
  });

  it('writes a one-day plan as a date, ending the day after (the end of an all-day event is exclusive)', () => {
    // Midnight at the start of 5 December in Malaysia is 4 December, 16:00 UTC.
    const ics = eventCalendar({ ...base, startsAt: new Date('2026-12-04T16:00:00Z'), endsAt: null, allDay: true }, NOW);
    expect(line(ics, 'DTSTART')).toBe('DTSTART;VALUE=DATE:20261205');
    expect(line(ics, 'DTEND')).toBe('DTEND;VALUE=DATE:20261206');
  });

  it('writes a trip from Friday to Sunday as ending on Monday: the stored end is the start of its last day', () => {
    // 11 to 13 December 2026: the last day, the 13th, starts at 12 December 16:00 UTC.
    const ics = eventCalendar({ ...base, startsAt: new Date('2026-12-10T16:00:00Z'), endsAt: new Date('2026-12-12T16:00:00Z'), allDay: true }, NOW);
    expect(line(ics, 'DTSTART')).toBe('DTSTART;VALUE=DATE:20261211');
    expect(line(ics, 'DTEND')).toBe('DTEND;VALUE=DATE:20261214');
  });

  it('ends a month correctly', () => {
    const ics = eventCalendar({ ...base, startsAt: new Date('2026-12-30T16:00:00Z'), endsAt: new Date('2026-12-30T16:00:00Z'), allDay: true }, NOW);
    expect(line(ics, 'DTSTART')).toBe('DTSTART;VALUE=DATE:20261231');
    expect(line(ics, 'DTEND')).toBe('DTEND;VALUE=DATE:20270101');
  });

  it('puts the plan before the link in the description, and escapes what ICS reserves', () => {
    const ics = eventCalendar({ ...base, title: 'Dinner, drinks; fun', place: 'A\\B', plan: 'Meet at 6\nBring snacks, a jacket; a hat', startsAt: new Date('2026-12-05T11:00:00Z'), endsAt: null, allDay: false }, NOW);
    expect(line(ics, 'SUMMARY')).toBe('SUMMARY:Dinner\\, drinks\\; fun');
    expect(line(ics, 'LOCATION')).toBe('LOCATION:A\\\\B');
    expect(line(ics, 'DESCRIPTION')).toBe('DESCRIPTION:Meet at 6\\nBring snacks\\, a jacket\\; a hat\\n\\nhttps://kabooom.example/events/ev1abc');
  });

  it('never lets a title with a line break start a new property', () => {
    const ics = eventCalendar({ ...base, title: 'Fun\r\nATTENDEE:mailto:evil@example.com', startsAt: new Date('2026-12-05T11:00:00Z'), endsAt: null, allDay: false }, NOW);
    expect(lines(ics).some(l => l.startsWith('ATTENDEE'))).toBe(false);
    expect(line(ics, 'SUMMARY')).toBe('SUMMARY:Fun\\nATTENDEE:mailto:evil@example.com');
  });

  it('folds long lines at 75 bytes, never inside a character, and unfolds to the same text', () => {
    const title = '🍲'.repeat(40);
    const ics = eventCalendar({ ...base, title, startsAt: new Date('2026-12-05T11:00:00Z'), endsAt: null, allDay: false }, NOW);
    for (const physical of ics.split('\r\n')) expect(new TextEncoder().encode(physical).length).toBeLessThanOrEqual(75);
    expect(ics).toContain('\r\n ');
    expect(line(ics, 'SUMMARY')).toBe(`SUMMARY:${title}`);
  });

  it('ends every line with CRLF', () => {
    const ics = eventCalendar({ ...base, startsAt: new Date('2026-12-05T11:00:00Z'), endsAt: null, allDay: false }, NOW);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  });
});

describe('calendarFileName', () => {
  it.each([
    ['Steamboat Night', 'steamboat-night.ics'],
    ['  Dinner @ Haidilao!! ', 'dinner-haidilao.ics'],
    ['🍲🍲🍲', 'event.ics'],
    ['a'.repeat(100), `${'a'.repeat(40)}.ics`],
  ])('%j is %j', (title, name) => expect(calendarFileName(title)).toBe(name));
});

describe('googleCalendarLink', () => {
  const base = { id: 'abc123def456', title: 'Steamboat Night', place: 'Haidilao SS15', plan: 'Meet at the lobby.', baseUrl: 'https://kabooom.example' };
  const parse = (link: string): Record<string, string> => { const url = new URL(link); return { origin: url.origin + url.pathname, ...Object.fromEntries(url.searchParams) }; };

  it('opens Google Calendar with the title, the times in UTC, the place and the plan with a link back', () => {
    const link = googleCalendarLink({ ...base, startsAt: new Date('2027-01-30T11:00:00Z'), endsAt: new Date('2027-01-30T14:00:00Z'), allDay: false });
    expect(parse(link)).toEqual({
      origin: 'https://calendar.google.com/calendar/render', action: 'TEMPLATE', text: 'Steamboat Night', dates: '20270130T110000Z/20270130T140000Z',
      details: 'Meet at the lobby.\n\nhttps://kabooom.example/events/abc123def456', location: 'Haidilao SS15', ctz: 'Asia/Kuala_Lumpur',
    });
  });

  it('gives an event with no end an hour, as the calendar file does', () => {
    const link = googleCalendarLink({ ...base, startsAt: new Date('2027-01-30T11:00:00Z'), endsAt: null, allDay: false });
    expect(parse(link).dates).toBe('20270130T110000Z/20270130T120000Z');
  });

  it('writes an all-day event as days, ending the day after its last, by the Malaysian calendar', () => {
    // 30 Jan 2027 in Malaysia is 29 Jan 16:00 UTC.
    const oneDay = googleCalendarLink({ ...base, startsAt: new Date('2027-01-29T16:00:00Z'), endsAt: null, allDay: true });
    expect(parse(oneDay).dates).toBe('20270130/20270131');
    const trip = googleCalendarLink({ ...base, startsAt: new Date('2027-01-29T16:00:00Z'), endsAt: new Date('2027-01-31T16:00:00Z'), allDay: true });
    expect(parse(trip).dates).toBe('20270130/20270202'); // 30 Jan to 1 Feb, so it ends before the 2nd
  });

  it('is the link alone when there is no plan, and keeps odd characters in the words as they are', () => {
    const link = googleCalendarLink({ ...base, title: 'Ah Kow & Co: "Dinner" #1', place: 'Jalan Ampang, KL', plan: '  ', startsAt: new Date('2027-01-30T11:00:00Z'), endsAt: null, allDay: false });
    const parsed = parse(link);
    expect(parsed.details).toBe('https://kabooom.example/events/abc123def456');
    expect(parsed.text).toBe('Ah Kow & Co: "Dinner" #1');
    expect(parsed.location).toBe('Jalan Ampang, KL');
  });
});

describe('map links', () => {
  it('search the words as typed, encoded', () => {
    expect(googleMapsLink('Haidilao SS15')).toBe('https://www.google.com/maps/search/?api=1&query=Haidilao%20SS15');
    expect(wazeLink('Haidilao SS15')).toBe('https://waze.com/ul?q=Haidilao%20SS15&navigate=yes');
    expect(appleMapsLink('Haidilao SS15')).toBe('https://maps.apple.com/?q=Haidilao%20SS15');
    expect(wazeLink('Jalan A&B #1, KL')).toBe('https://waze.com/ul?q=Jalan%20A%26B%20%231%2C%20KL&navigate=yes');
  });
});
