import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, eventWithMembers } from './helpers/people';
import { refusal } from './helpers/rules';
import { activity, events, participants } from '../../src/lib/db/schema';
import { getEventForUser, updateEvent } from '../../src/lib/events';
import { eventFormValues } from '../../src/lib/event-form';
import { newId } from '../../src/lib/ids';
import type { Notice } from '../../src/lib/notify';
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

describe('letting members share the invite link (review #14)', () => {
  const base = { title: 'Steamboat Night', startDate: '2027-01-30', startTime: '19:00', place: 'Haidilao SS15' };

  it('keeps the link to the organiser until they say otherwise', async () => {
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    const asAina = await getEventForUser(t.db, aina, eventId, now);
    expect(asAina).toMatchObject({ membersCanInvite: false, joinToken: expect.any(String) });
    expect((await getEventForUser(t.db, fariq, eventId, now)).joinToken).toBeNull();
  });

  it('shows the same link to every member once the organiser lets them, and hides it again when they stop', async () => {
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    const token = (await getEventForUser(t.db, aina, eventId, now)).joinToken;

    await updateEvent(t.db, aina, eventId, { ...base, membersCanInvite: true }, now);
    const asFariq = await getEventForUser(t.db, fariq, eventId, now);
    expect(asFariq).toMatchObject({ membersCanInvite: true, joinToken: token });

    await updateEvent(t.db, aina, eventId, { ...base, membersCanInvite: false }, now);
    expect(await getEventForUser(t.db, fariq, eventId, now)).toMatchObject({ membersCanInvite: false, joinToken: null });
  });

  it("is shown to someone who answered Can't go, but not to someone who hasn't answered", async () => {
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    await updateEvent(t.db, aina, eventId, { ...base, membersCanInvite: true }, now);
    await t.db.update(participants).set({ answer: 'declined' }).where(eq(participants.userId, fariq.id));
    expect((await getEventForUser(t.db, fariq, eventId, now)).joinToken).not.toBeNull();
    await t.db.insert(participants).values({ id: newId(), eventId, email: sam.email, userId: sam.id, role: 'guest' });
    expect(await getEventForUser(t.db, sam, eventId, now)).toMatchObject({ membersCanInvite: true, joinToken: null });
  });

  it('is left as it is by a save that does not mention it, and saving it alone tells nobody', async () => {
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    await updateEvent(t.db, aina, eventId, { ...base, membersCanInvite: true }, now);
    await updateEvent(t.db, aina, eventId, { ...base, place: 'Sunway Pyramid' }, now);
    expect((await row(eventId)).membersCanInvite).toBe(true);

    // The place change above told Aina and Fariq (a line each); switching the setting alone adds nothing.
    const linesNow = async () => (await t.db.select().from(activity).where(eq(activity.eventId, eventId))).length;
    const before = await linesNow();
    expect(before).toBeGreaterThan(0);
    const outbox: Notice[] = [];
    await updateEvent(t.db, aina, eventId, { ...base, place: 'Sunway Pyramid', membersCanInvite: false }, now, outbox);
    expect((await row(eventId)).membersCanInvite).toBe(false);
    expect(outbox).toEqual([]);
    expect(await linesNow()).toBe(before);
  });

  it('is the organiser\'s to change: a member may not, and neither may a stranger', async () => {
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    expect((await refusal(updateEvent(t.db, fariq, eventId, { ...base, membersCanInvite: true }, now))).kind).toBe('forbidden');
    expect((await refusal(updateEvent(t.db, sam, eventId, { ...base, membersCanInvite: true }, now))).kind).toBe('not_found');
    expect((await row(eventId)).membersCanInvite).toBe(false);
  });
});
