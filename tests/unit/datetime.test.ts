import { describe, it, expect } from 'vitest';
import {
  parseMalaysiaDateTime, startOfMalaysiaDay, isWithinFiveYears,
  parseEventWhen, whenFields, formatEventWhen, isPastEvent, isHappeningNow, eventWhenText, soonLabel, type WhenFields,
} from '../../src/lib/datetime';

describe('Malaysia time', () => {
  it('reads a date and time in Malaysia as UTC', () =>
    expect(parseMalaysiaDateTime('2026-10-31', '19:00')?.toISOString()).toBe('2026-10-31T11:00:00.000Z'));
  it.each([['2026-02-30', '19:00'], ['2026-10-31', '24:00'], ['31/10/2026', '19:00'], ['', '19:00'], ['2026-10-31', '']])(
    'refuses %j %j', (date, time) => expect(parseMalaysiaDateTime(date, time)).toBeNull());
  it('starts the day at midnight in Malaysia', () =>
    expect(startOfMalaysiaDay(new Date('2026-11-13T17:30:00Z')).toISOString()).toBe('2026-11-13T16:00:00.000Z'));
  it('allows five years ahead and no more', () => {
    const now = new Date('2026-11-13T00:00:00Z');
    expect(isWithinFiveYears(new Date('2031-11-12T00:00:00Z'), now)).toBe(true);
    expect(isWithinFiveYears(new Date('2031-11-14T00:00:00Z'), now)).toBe(false);
  });
});

// Noon on Saturday 14 November 2026 in Malaysia.
const now = new Date('2026-11-14T04:00:00Z');
const at = (iso: string) => new Date(iso);
const blank: WhenFields = { startDate: '', startTime: '', endDate: '', endTime: '' };
const read = (fields: Partial<WhenFields>) => parseEventWhen({ ...blank, ...fields }, now);
const stored = (fields: Partial<WhenFields>) => {
  const result = read(fields);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return [result.when.startsAt.toISOString(), result.when.endsAt?.toISOString() ?? null, result.when.allDay];
};

describe('reading the When fields', () => {
  it('reads a single all-day date', () =>
    expect(stored({ startDate: '2026-12-05' })).toEqual(['2026-12-04T16:00:00.000Z', null, true]));
  it('reads an all-day range, ending at the start of its last day', () =>
    expect(stored({ startDate: '2026-12-05', endDate: '2026-12-07' })).toEqual(['2026-12-04T16:00:00.000Z', '2026-12-06T16:00:00.000Z', true]));
  it('treats an end date equal to the start date as no end', () => {
    expect(stored({ startDate: '2026-12-05', endDate: '2026-12-05' })).toEqual(['2026-12-04T16:00:00.000Z', null, true]);
    expect(stored({ startDate: '2026-12-05', startTime: '19:00', endDate: '2026-12-05' })).toEqual(['2026-12-05T11:00:00.000Z', null, false]);
  });
  it('reads a start time alone, and a time range on one day', () => {
    expect(stored({ startDate: '2026-12-05', startTime: '19:00' })).toEqual(['2026-12-05T11:00:00.000Z', null, false]);
    expect(stored({ startDate: '2026-12-05', startTime: '19:00', endTime: '22:00' })).toEqual(['2026-12-05T11:00:00.000Z', '2026-12-05T14:00:00.000Z', false]);
  });
  it('ends a late night on the next day when no end date is given', () =>
    expect(stored({ startDate: '2026-12-05', startTime: '22:00', endTime: '02:00' })).toEqual(['2026-12-05T14:00:00.000Z', '2026-12-05T18:00:00.000Z', false]));
  it('reads times across several days', () =>
    expect(stored({ startDate: '2026-12-05', startTime: '19:00', endDate: '2026-12-07', endTime: '11:00' })).toEqual(['2026-12-05T11:00:00.000Z', '2026-12-07T03:00:00.000Z', false]));
  it('allows dates in the past', () => expect(read({ startDate: '2026-01-10' }).ok).toBe(true));
  it.each([
    [{}, { startDate: 'Pick a start date.' }],
    [{ startDate: '2026-02-30' }, { startDate: 'Pick a start date.' }],
    [{ startDate: '2026-12-05', startTime: '25:00' }, { startTime: 'Pick a time, or leave it empty.' }],
    [{ startDate: '2026-12-05', endDate: '05/12/2026' }, { endDate: 'Pick a date, or leave it empty.' }],
    [{ startDate: '2026-12-05', endTime: '22:00' }, { endTime: 'Add a start time, or leave the end time empty.' }],
    [{ startDate: '2026-12-05', startTime: '19:00', endDate: '2026-12-07' }, { endTime: 'Add an end time, or leave the end date empty.' }],
    [{ startDate: '2026-12-05', endDate: '2026-12-04' }, { endDate: 'The end must be after the start.' }],
    [{ startDate: '2026-12-05', startTime: '19:00', endTime: '19:00' }, { endTime: 'The end must be after the start.' }],
    [{ startDate: '2026-12-05', startTime: '19:00', endDate: '2026-12-04', endTime: '20:00' }, { endDate: 'The end must be after the start.' }],
    [{ startDate: '2031-11-15' }, { startDate: "That's more than five years away." }],
    [{ startDate: '2026-12-05', endDate: '2031-11-15' }, { endDate: "That's more than five years away." }],
  ])('refuses %j', (fields, errors) => expect(read(fields)).toEqual({ ok: false, errors }));
});

describe('filling the When fields back in', () => {
  it.each([
    { startDate: '2026-12-05', startTime: '', endDate: '', endTime: '' },
    { startDate: '2026-12-05', startTime: '', endDate: '2026-12-07', endTime: '' },
    { startDate: '2026-12-05', startTime: '19:00', endDate: '', endTime: '' },
    { startDate: '2026-12-05', startTime: '19:00', endDate: '', endTime: '22:00' },
    { startDate: '2026-12-05', startTime: '19:00', endDate: '2026-12-07', endTime: '11:00' },
  ])('gives back %j', fields => {
    const result = parseEventWhen(fields, now);
    expect(result.ok && whenFields(result.when)).toEqual(fields);
  });
  it('writes a late night out with its end date', () => {
    const result = parseEventWhen({ startDate: '2026-12-05', startTime: '22:00', endDate: '', endTime: '02:00' }, now);
    expect(result.ok && whenFields(result.when)).toEqual({ startDate: '2026-12-05', startTime: '22:00', endDate: '2026-12-06', endTime: '02:00' });
  });
});

describe('writing when', () => {
  it.each([
    [{ startsAt: at('2026-12-04T16:00:00Z'), endsAt: null, allDay: true }, 'Sat, 5 Dec'],
    [{ startsAt: at('2026-12-03T16:00:00Z'), endsAt: at('2026-12-05T16:00:00Z'), allDay: true }, 'Fri, 4 Dec – Sun, 6 Dec'],
    [{ startsAt: at('2026-12-05T11:00:00Z'), endsAt: null, allDay: false }, 'Sat, 5 Dec · 7:00 PM'],
    [{ startsAt: at('2026-12-05T11:00:00Z'), endsAt: at('2026-12-05T14:00:00Z'), allDay: false }, 'Sat, 5 Dec · 7:00 PM – 10:00 PM'],
    [{ startsAt: at('2026-12-04T11:00:00Z'), endsAt: at('2026-12-06T03:00:00Z'), allDay: false }, 'Fri, 4 Dec, 7:00 PM – Sun, 6 Dec, 11:00 AM'],
    [{ startsAt: at('2026-12-05T14:00:00Z'), endsAt: at('2026-12-05T18:00:00Z'), allDay: false }, 'Sat, 5 Dec, 10:00 PM – Sun, 6 Dec, 2:00 AM'],
    [{ startsAt: at('2027-01-29T16:00:00Z'), endsAt: null, allDay: false }, 'Sat, 30 Jan 2027 · 12:00 AM'],
    [{ startsAt: at('2026-12-30T16:00:00Z'), endsAt: at('2026-12-31T16:00:00Z'), allDay: true }, 'Thu, 31 Dec – Fri, 1 Jan 2027'],
    [{ startsAt: at('2025-12-04T16:00:00Z'), endsAt: null, allDay: true }, 'Fri, 5 Dec 2025'],
  ])('writes %j as %s', (when, text) => expect(formatEventWhen(when, now)).toBe(text));
  it('leaves the year out once it is that year in Malaysia', () =>
    expect(formatEventWhen({ startsAt: at('2027-01-30T11:00:00Z'), endsAt: null, allDay: false }, at('2026-12-31T17:00:00Z'))).toBe('Sat, 30 Jan · 7:00 PM'));
});

describe('past or upcoming', () => {
  it.each([
    ['last night', { startsAt: at('2026-11-13T11:00:00Z'), endsAt: null }, true],
    ['this morning', { startsAt: at('2026-11-14T01:00:00Z'), endsAt: null }, false],
    ['a range whose last day is today', { startsAt: at('2026-11-12T16:00:00Z'), endsAt: at('2026-11-13T16:00:00Z') }, false],
    ['a range that ended yesterday', { startsAt: at('2026-11-11T16:00:00Z'), endsAt: at('2026-11-12T16:00:00Z') }, true],
    ['a trip still going', { startsAt: at('2026-11-13T11:00:00Z'), endsAt: at('2026-11-15T03:00:00Z') }, false],
  ])('%s is past: %s', (_, when, past) => expect(isPastEvent(when, now)).toBe(past));
});

describe('happening now', () => {
  it.each([
    ['an all-day event today', { startsAt: at('2026-11-13T16:00:00Z'), endsAt: null }, true],
    ['an evening that started an hour ago', { startsAt: at('2026-11-14T03:00:00Z'), endsAt: null }, true],
    ['a trip in its second day', { startsAt: at('2026-11-12T16:00:00Z'), endsAt: at('2026-11-15T16:00:00Z') }, true],
    ['tonight', { startsAt: at('2026-11-14T11:00:00Z'), endsAt: null }, false],
    ['yesterday', { startsAt: at('2026-11-13T11:00:00Z'), endsAt: null }, false],
  ])('%s: %s', (_, when, happening) => expect(isHappeningNow(when, now)).toBe(happening));
});

// Quick wins: how soon an event is, by Malaysian calendar days, for the tag on its tile. `now` is noon in Malaysia on Sat 14 Nov.
describe('how soon', () => {
  it.each([
    ['tonight', '2026-11-14T11:00:00Z', 'Today'],
    ['a minute before midnight tonight', '2026-11-14T15:59:00Z', 'Today'],
    ['just after midnight', '2026-11-14T16:00:00Z', 'Tomorrow'],
    ['an all-day event tomorrow', '2026-11-14T16:00:00Z', 'Tomorrow'],
    ['tomorrow night', '2026-11-15T11:00:00Z', 'Tomorrow'],
    ['the day after', '2026-11-16T01:00:00Z', 'In 2 days'],
    ['six days on', '2026-11-20T11:00:00Z', 'In 6 days'],
  ])('%s (%s) says %s', (_, startsAt, label) => expect(soonLabel({ startsAt: at(startsAt) }, now)).toBe(label));

  it.each([
    ['a week on: the date is enough', '2026-11-21T11:00:00Z'],
    ['started an hour ago', '2026-11-14T03:00:00Z'],
    ['starting this very minute', '2026-11-14T04:00:00Z'],
    ['an all-day event today, which has started', '2026-11-13T16:00:00Z'],
    ['yesterday', '2026-11-13T11:00:00Z'],
  ])('%s (%s) has no tag', (_, startsAt) => expect(soonLabel({ startsAt: at(startsAt) }, now)).toBeNull());

  it('counts calendar days, not 24 hours: at 11:59 PM, an event at 12:30 AM is tomorrow', () => {
    const lateNight = at('2026-11-14T15:59:00Z');
    expect(soonLabel({ startsAt: at('2026-11-14T16:30:00Z') }, lateNight)).toBe('Tomorrow');
    expect(soonLabel({ startsAt: at('2026-11-15T15:30:00Z') }, lateNight)).toBe('Tomorrow');
    expect(soonLabel({ startsAt: at('2026-11-15T16:30:00Z') }, lateNight)).toBe('In 2 days');
  });
});

describe('when a vote is open', () => {
  it('says the date is still to be decided', () => {
    const when = { startsAt: at('2026-12-04T16:00:00Z'), endsAt: null, allDay: true };
    expect(eventWhenText({ ...when, dateVoteOpen: true }, now)).toBe('Date to be decided');
    expect(eventWhenText({ ...when, dateVoteOpen: false }, now)).toBe('Sat, 5 Dec');
    expect(eventWhenText(when, now)).toBe('Sat, 5 Dec');
  });
});
