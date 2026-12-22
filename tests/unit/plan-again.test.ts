import { describe, expect, it } from 'vitest';
import { addDays, addMonths, daysBetween, peopleLine, suggestDates, withDate } from '../../src/lib/plan-again';
import { isYmd } from '../../src/lib/datetime';
import { emptyEventForm } from '../../src/lib/event-form';

/** Plan again: the dates to offer, and the words around them. */

describe('isYmd', () => {
  it('accepts a real date written year-month-day, and nothing else', () => {
    expect(isYmd('2027-02-28')).toBe(true);
    expect(isYmd('2028-02-29')).toBe(true);
    for (const bad of ['2027-02-29', '2027-13-01', '2027-00-10', '27-02-10', '2027-2-3', '', 'tomorrow', '2027-02-28T00:00']) expect(isYmd(bad), bad).toBe(false);
  });
});

describe('addDays and daysBetween', () => {
  it('counts across month and year ends, and back', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3);
    expect(daysBetween('2027-01-02', '2026-12-30')).toBe(-3);
  });
});

describe('addMonths', () => {
  it('keeps the day of the month', () => {
    expect(addMonths('2027-01-15', 1)).toBe('2027-02-15');
    expect(addMonths('2026-11-20', 3)).toBe('2027-02-20');
  });

  it('falls back to the last day of a month that is too short', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2027-03-31', 1)).toBe('2027-04-30');
    expect(addMonths('2027-03-31', -1)).toBe('2027-02-28');
  });

  it('counts the months from the first date, not from the last, so a short month does not drag the day down for good', () => {
    expect(addMonths('2027-01-31', 2)).toBe('2027-03-31');
  });
});

describe('suggestDates', () => {
  it('weekly stays on the old weekday; monthly on the old day of the month; both are after today', () => {
    // Saturday 30 Jan 2027, looked at from Monday 1 Feb.
    expect(suggestDates('2027-01-30', '2027-02-01')).toEqual({ weekly: '2027-02-06', monthly: '2027-02-28' });
  });

  it('for an event that is still ahead, the next one is a week or a month after it', () => {
    expect(suggestDates('2027-03-06', '2027-02-01')).toEqual({ weekly: '2027-03-13', monthly: '2027-04-06' });
  });

  it('skips as many weeks as have passed', () => {
    const { weekly } = suggestDates('2027-01-02', '2027-03-10');
    expect(weekly).toBe('2027-03-13');
    expect(new Date(`${weekly}T00:00:00Z`).getUTCDay()).toBe(new Date('2027-01-02T00:00:00Z').getUTCDay());
  });

  it('never suggests today, only later', () => {
    // The old day itself, looked at on that day: next week, not today.
    expect(suggestDates('2027-01-30', '2027-01-30').weekly).toBe('2027-02-06');
    expect(suggestDates('2027-01-30', '2027-02-06').weekly).toBe('2027-02-13');
    expect(suggestDates('2027-01-30', '2027-02-28').monthly).toBe('2027-03-30');
  });
});

describe('withDate', () => {
  const base = { ...emptyEventForm(), title: 'Port Dickson', startTime: '09:00', endTime: '18:00' };

  it('gives a one-day event no end date', () => {
    expect(withDate(base, '2027-03-06', 0)).toMatchObject({ startDate: '2027-03-06', endDate: '', startTime: '09:00', endTime: '18:00' });
  });

  it('keeps a trip as long as it was', () => {
    expect(withDate(base, '2027-03-05', 2)).toMatchObject({ startDate: '2027-03-05', endDate: '2027-03-07' });
  });
});

describe('peopleLine', () => {
  it('names up to three, then counts the rest', () => {
    expect(peopleLine(['Fariq'], 1)).toBe('Fariq');
    expect(peopleLine(['Fariq', 'Mei'], 2)).toBe('Fariq and Mei');
    expect(peopleLine(['Fariq', 'Mei', 'Sam'], 3)).toBe('Fariq, Mei and Sam');
    expect(peopleLine(['Fariq', 'Mei', 'Sam', 'Wei'], 4)).toBe('Fariq, Mei, Sam and 1 other');
    expect(peopleLine(['Fariq', 'Mei', 'Sam', 'Wei'], 9)).toBe('Fariq, Mei, Sam and 6 others');
  });
});
