import { describe, it, expect } from 'vitest';
import { eventFormValues } from '../../src/lib/event-form';

describe('the event form', () => {
  it('fills itself back in from an event', () =>
    expect(eventFormValues({
      title: 'Penang trip', place: 'George Town', plan: 'Ferry at 9', allDay: true,
      startsAt: new Date('2027-02-04T16:00:00Z'), endsAt: new Date('2027-02-06T16:00:00Z'),
    })).toEqual({ title: 'Penang trip', startDate: '2027-02-05', startTime: '', endDate: '2027-02-07', endTime: '', place: 'George Town', plan: 'Ferry at 9', answerBy: '' }));
});
