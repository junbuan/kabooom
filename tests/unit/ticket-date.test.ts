import { describe, it, expect } from 'vitest';
import { stubDate } from '../../src/lib/datetime';

// The date on an event's ticket stub: weekday, day and month, in Malaysian time (UTC+8, no daylight saving).
describe('stubDate', () => {
  const now = new Date('2026-12-08T04:00:00Z');

  it('reads the day in Malaysia, not in UTC', () => {
    // 16:30 UTC on 5 December is half past midnight on Sunday 6 December in Kuala Lumpur.
    expect(stubDate(new Date('2026-12-05T16:30:00Z'), now)).toEqual({ weekday: 'Sun', day: '6', month: 'Dec' });
  });

  it('keeps the day as a plain number, with no leading zero', () => {
    expect(stubDate(new Date('2026-12-28T12:30:00Z'), now).day).toBe('28');
    expect(stubDate(new Date('2026-12-09T04:00:00Z'), now).day).toBe('9');
  });

  it('adds the year to the month when the event is in another year', () => {
    expect(stubDate(new Date('2027-02-06T11:00:00Z'), now)).toEqual({ weekday: 'Sat', day: '6', month: 'Feb 2027' });
  });

  it('judges "this year" in Malaysia too', () => {
    // 17:00 UTC on 31 December 2026 is already 1 January 2027 in Kuala Lumpur.
    const newYearsEve = new Date('2026-12-31T17:00:00Z');
    expect(stubDate(newYearsEve, new Date('2026-12-31T10:00:00Z')).month).toBe('Jan 2027');
    expect(stubDate(newYearsEve, new Date('2027-01-02T00:00:00Z')).month).toBe('Jan');
  });
});
