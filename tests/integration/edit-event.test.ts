import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, eventWithMembers } from './helpers/people';
import { refusal } from './helpers/rules';
import { events } from '../../src/lib/db/schema';
import { getEventForUser, updateEvent } from '../../src/lib/events';
import { eventFormValues } from '../../src/lib/event-form';
import type { SessionUser } from '../../src/lib/session';

let t: TestDb;
let aina: SessionUser, fariq: SessionUser, sam: SessionUser;

beforeAll(async () => {
  t = await createTestDb();
  aina = await addUser(t.db, 'Aina');
  fariq = await addUser(t.db, 'Fariq');
  sam = await addUser(t.db, 'Sam');
});
afterAll(async () => { await t.drop(); });

// Noon in Malaysia on Friday 13 November 2026.
const now = new Date('2026-11-13T04:00:00Z');
const row = async (id: string) => (await t.db.select().from(events).where(eq(events.id, id)))[0];

describe('editing an event', () => {
  it('the organiser changes the title, the dates, the place and the plan', async () => {
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    await updateEvent(t.db, aina, eventId, { title: 'Penang trip', startDate: '2027-02-05', endDate: '2027-02-07', place: 'George Town', plan: 'Ferry at 9' }, now);
    expect(await row(eventId)).toMatchObject({
      title: 'Penang trip', location: 'George Town', description: 'Ferry at 9', allDay: true,
      startsAt: new Date('2027-02-04T16:00:00Z'), endsAt: new Date('2027-02-06T16:00:00Z'),
    });
  });

  it('saving an untouched event keeps it exactly', async () => {
    const { eventId } = await eventWithMembers(t.db, aina, []);
    const before = await row(eventId);
    await updateEvent(t.db, aina, eventId, eventFormValues(await getEventForUser(t.db, aina, eventId, now)), now);
    const after = await row(eventId);
    expect({ ...after, updatedAt: null }).toEqual({ ...before, updatedAt: null });
  });

  it('clearing the end removes it', async () => {
    const { eventId } = await eventWithMembers(t.db, aina, []);
    const base = { title: 'Steamboat Night', startDate: '2027-01-30', startTime: '19:00', place: 'Haidilao SS15' };
    await updateEvent(t.db, aina, eventId, { ...base, endTime: '22:00' }, now);
    expect((await row(eventId)).endsAt).toEqual(new Date('2027-01-30T14:00:00Z'));
    await updateEvent(t.db, aina, eventId, base, now);
    expect((await row(eventId)).endsAt).toBeNull();
  });

  it('only the organiser may, and bad input is refused as when creating', async () => {
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    const input = { title: 'x', startDate: '2027-01-30', place: 'y' };
    expect((await refusal(updateEvent(t.db, fariq, eventId, input, now))).kind).toBe('forbidden');
    expect((await refusal(updateEvent(t.db, sam, eventId, input, now))).kind).toBe('not_found');
    expect(await refusal(updateEvent(t.db, aina, eventId, { ...input, endDate: '2027-01-29' }, now)))
      .toMatchObject({ kind: 'validation', fields: { endDate: 'The end must be after the start.' } });
  });
});
