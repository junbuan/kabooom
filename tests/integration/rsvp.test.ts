import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { noDeadlock, untilSomeoneWaits } from './helpers/locks';
import { addUser, eventWithMembers } from './helpers/people';
import { refusal } from './helpers/rules';
import { bills, events, participants } from '../../src/lib/db/schema';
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

describe('answering at the same moment as something else in the event', () => {
  // Locks are the risk here, not the outcome (see helpers/locks.ts). This time the rule is answering and the probe is on
  // the other side: it holds the event's row, as a rule does to serialise changes to the event, and then adds a bill that
  // names the person answering. The bill needs a share of that person's row, and their line needs a share of the event's.
  it("doesn't deadlock with something that holds the event, then names the person answering", async () => {
    const { aina, mei } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [mei]);
    let holding!: () => void;
    const holdsEvent = new Promise<void>(resolve => { holding = resolve; });
    let letGo!: () => void;
    const hold = new Promise<void>(resolve => { letGo = resolve; });
    const adding = t.db.transaction(async tx => {
      await tx.select({ id: events.id }).from(events).where(eq(events.id, eventId)).for('update');
      holding();
      await hold;
      await tx.insert(bills).values({
        id: newId(), eventId, payerParticipantId: pid(mei), createdByParticipantId: pid(mei), description: 'Haidilao SS15', totalSen: 27550,
      });
    });
    await Promise.race([holdsEvent, adding]);
    // The event is held before Mei answers, so her line is the one that has to wait for it.
    const answering = setAnswer(t.db, mei, eventId, 'maybe');
    const outcomes = Promise.allSettled([adding, answering]);
    try {
      await untilSomeoneWaits(t);
    } finally {
      letGo();
    }
    const [added, answered] = await outcomes;
    noDeadlock(added);
    noDeadlock(answered);
    // Neither side has a reason to be refused: the bill is added and her answer is saved.
    expect(added.status).toBe('fulfilled');
    expect(answered.status).toBe('fulfilled');
    expect((await getEventForUser(t.db, mei, eventId)).you.answer).toBe('maybe');
  });
});
