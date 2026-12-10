import { describe, expect, it } from 'vitest';
import { formatYmd, isYmd } from '../../src/lib/datetime';
import { eventInputSchemaAt } from '../../src/lib/events';
import { eventFormValues } from '../../src/lib/event-form';

/** The answer-by date on the event form: a day, on or before the event's own. */

const now = new Date('2026-12-10T04:00:00Z');
const parse = (input: Record<string, string | undefined>) =>
  eventInputSchemaAt(now).safeParse({ title: 'Steamboat Night', place: 'Haidilao SS15', startDate: '2027-01-30', startTime: '19:00', ...input });
const messageOn = (input: Record<string, string | undefined>, field: string) => {
  const result = parse(input);
  return result.success ? undefined : result.error.issues.find(issue => issue.path[0] === field)?.message;
};

describe('the answer-by field', () => {
  it('may be left empty, and a day before or on the start date is fine', () => {
    expect(parse({}).success).toBe(true);
    expect(parse({ answerBy: '' }).success).toBe(true);
    expect(parse({ answerBy: '2027-01-25' }).success).toBe(true);
    expect(parse({ answerBy: '2027-01-30' }).success).toBe(true);
  });

  it('is refused when it is not a day, or comes after the event starts', () => {
    expect(messageOn({ answerBy: 'soon' }, 'answerBy')).toBe('Pick a date.');
    expect(messageOn({ answerBy: '2027-02-30' }, 'answerBy')).toBe('Pick a date.');
    expect(messageOn({ answerBy: '2027-01-31' }, 'answerBy')).toBe("Pick a day on or before the event's start date.");
  });

  it('is not refused for being in the past, so an old event can still be edited', () => {
    expect(parse({ answerBy: '2026-11-01' }).success).toBe(true);
  });

  it('says nothing about the answer-by day while the start date itself is wrong: that is the message', () => {
    expect(messageOn({ startDate: 'tomorrow', answerBy: '2027-01-25' }, 'answerBy')).toBeUndefined();
    expect(messageOn({ startDate: 'tomorrow', answerBy: '2027-01-25' }, 'startDate')).toBeDefined();
  });
});

describe('the form values', () => {
  it('start with the answer-by date of an event, or empty', () => {
    const when = { startsAt: new Date('2027-01-30T11:00:00Z'), endsAt: null, allDay: false };
    expect(eventFormValues({ ...when, title: 'x', place: 'y', plan: '', answerBy: '2027-01-25' }).answerBy).toBe('2027-01-25');
    expect(eventFormValues({ ...when, title: 'x', place: 'y', plan: '', answerBy: null }).answerBy).toBe('');
    expect(eventFormValues({ ...when, title: 'x', place: 'y', plan: '' }).answerBy).toBe('');
  });
});

describe('isYmd and formatYmd', () => {
  it('know a real day, and write it as the app does, with the year once it is not this one', () => {
    expect(isYmd('2027-01-25')).toBe(true);
    expect(isYmd('2027-1-25')).toBe(false);
    expect(formatYmd('2026-12-25', now)).toBe('Fri, 25 Dec');
    expect(formatYmd('2027-01-25', now)).toBe('Mon, 25 Jan 2027');
    expect(formatYmd('not a day', now)).toBe('not a day');
  });
});
