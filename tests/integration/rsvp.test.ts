import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, eventWithMembers } from './helpers/people';
import { refusal } from './helpers/rules';
import { events, participants } from '../../src/lib/db/schema';
import { getEventForUser, listEventsForUser, requireMember, setAnswer } from '../../src/lib/events';
import { newId } from '../../src/lib/ids';

/** Going, Maybe and Can't go (spec §6.2). */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const people = async () => ({
  aina: await addUser(t.db, 'Aina'), fariq: await addUser(t.db, 'Fariq'), mei: await addUser(t.db, 'Mei'), sam: await addUser(t.db, 'Sam'),
});

describe('answering an event', () => {
  it('lets an invited person answer, change their mind, and keeps the organiser going', async () => {
    const { aina, mei, sam } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, []);
    await t.db.insert(participants).values({ id: newId(), eventId, email: mei.email, userId: mei.id, role: 'guest' });
    await expect(requireMember(t.db, mei, eventId)).rejects.toMatchObject({ kind: 'not_found' });
    expect((await getEventForUser(t.db, mei, eventId)).you).toMatchObject({ answer: 'invited', joined: false });
    await setAnswer(t.db, mei, eventId, 'maybe');
    expect((await getEventForUser(t.db, mei, eventId)).you).toMatchObject({ answer: 'maybe', joined: true });
    await setAnswer(t.db, mei, eventId, 'declined');
    await setAnswer(t.db, mei, eventId, 'going');
    expect((await getEventForUser(t.db, mei, eventId)).you.answer).toBe('going');
    expect((await refusal(setAnswer(t.db, aina, eventId, 'maybe'))).message).toBe("You're organising, so you're always going.");
    expect((await refusal(setAnswer(t.db, sam, eventId, 'going'))).kind).toBe('not_found');
  });

  it('takes no answers on a cancelled event', async () => {
    const { aina, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [mei]);
    await t.db.update(events).set({ cancelledAt: new Date() }).where(eq(events.id, eventId));
    expect((await refusal(setAnswer(t.db, mei, eventId, 'declined'))).message).toBe('This event was cancelled.');
  });

  it('groups members by answer and counts only Going on the boxes', async () => {
    const { aina, fariq, mei, sam } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei, sam]);
    await setAnswer(t.db, mei, eventId, 'declined');
    await setAnswer(t.db, sam, eventId, 'maybe');
    const view = await getEventForUser(t.db, fariq, eventId);
    expect(view.members.map(m => [m.name, m.answer])).toEqual([['Aina', 'going'], ['Fariq', 'going'], ['Sam', 'maybe'], ['Mei', 'declined']]);
    const lists = await listEventsForUser(t.db, mei);
    expect(lists.upcoming.find(e => e.id === eventId)).toMatchObject({ answer: 'declined', memberCount: 2 });
  });

  it("keeps events you said you can't go to out of History", async () => {
    const { aina, fariq, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    await t.db.update(events).set({ startsAt: new Date('2026-01-10T11:00:00Z') }).where(eq(events.id, eventId));
    await setAnswer(t.db, mei, eventId, 'declined');
    await setAnswer(t.db, fariq, eventId, 'maybe');
    expect((await listEventsForUser(t.db, mei)).past.map(e => e.id)).toEqual([]);
    expect((await listEventsForUser(t.db, fariq)).past.map(e => e.id)).toEqual([eventId]);
  });
});
