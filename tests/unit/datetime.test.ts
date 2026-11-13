import { describe, it, expect } from 'vitest';
import { parseMalaysiaDateTime, startOfMalaysiaDay, formatEventTime, isWithinFiveYears } from '../../src/lib/datetime';

describe('Malaysia time', () => {
  it('reads a date and time in Malaysia as UTC', () =>
    expect(parseMalaysiaDateTime('2026-10-31', '19:00')?.toISOString()).toBe('2026-10-31T11:00:00.000Z'));
  it.each([['2026-02-30', '19:00'], ['2026-10-31', '24:00'], ['31/10/2026', '19:00'], ['', '19:00'], ['2026-10-31', '']])(
    'refuses %j %j', (date, time) => expect(parseMalaysiaDateTime(date, time)).toBeNull());
  it('formats in Malaysia time', () => {
    expect(formatEventTime(new Date('2026-10-31T11:00:00Z'))).toBe('Sat, 31 Oct · 7:00 PM');
    expect(formatEventTime(new Date('2027-01-29T16:00:00Z'))).toBe('Sat, 30 Jan · 12:00 AM');
    expect(formatEventTime(new Date('2027-01-30T04:05:00Z'))).toBe('Sat, 30 Jan · 12:05 PM');
  });
  it('starts the day at midnight in Malaysia', () =>
    expect(startOfMalaysiaDay(new Date('2026-11-13T17:30:00Z')).toISOString()).toBe('2026-11-13T16:00:00.000Z'));
  it('allows five years ahead and no more', () => {
    const now = new Date('2026-11-13T00:00:00Z');
    expect(isWithinFiveYears(new Date('2031-11-12T00:00:00Z'), now)).toBe(true);
    expect(isWithinFiveYears(new Date('2031-11-14T00:00:00Z'), now)).toBe(false);
  });
});
