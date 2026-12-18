import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, eventWithMembers, participantOf } from './helpers/people';
import { createEvent, setAnswer } from '../../src/lib/events';
import { leaveEvent } from '../../src/lib/membership';
import { participants } from '../../src/lib/db/schema';
import type { Mailer, MailMessage } from '../../src/lib/mail/mailer';
import { inviteSamePeople, planAgain } from '../../src/lib/plan-again';
import { newId } from '../../src/lib/ids';

/** Plan again: a new event that starts as a copy of one you were in, and, for its organiser, inviting the same people. */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const now = new Date('2027-02-01T04:00:00Z');
const sent: MailMessage[] = [];
const mailer: Mailer = { kind: 'capture', async send(message) { sent.push(message); } };
const deps = () => ({ db: t.db, mailer, baseUrl: 'https://kabooom.example' });
beforeEach(() => { sent.length = 0; });

async function steamboat(extra = 3) {
  const aina = await addUser(t.db, 'Aina');
  const friends = [];
  for (const name of ['Fariq', 'Mei', 'Sam', 'Wei'].slice(0, extra)) friends.push(await addUser(t.db, name));
  const { eventId, pid } = await eventWithMembers(t.db, aina, friends);
  return { aina, friends, eventId, pid };
}

describe('planAgain', () => {
  it("starts the form from the old event's name, place, plan and times, with no date, and offers next week and next month", async () => {
    const aina = await addUser(t.db, 'Aina');
    const { id } = await createEvent(t.db, aina, { title: 'Steamboat Night', startDate: '2027-01-30', startTime: '19:00', endTime: '22:00', place: 'Haidilao SS15', plan: 'Meet at the lobby.' }, now);
    const again = await planAgain(t.db, aina, id, null, now);
    expect(again).not.toBeNull();
    expect(again!.from).toEqual({ id, title: 'Steamboat Night' });
    // The answer-by date is not carried over: it was for the old event.
    expect(again!.values).toEqual({ title: 'Steamboat Night', startDate: '', startTime: '19:00', endDate: '', endTime: '22:00', place: 'Haidilao SS15', plan: 'Meet at the lobby.', answerBy: '' });
    // 30 Jan 2027 was a Saturday: from 1 Feb, next week is Saturday 6 Feb, and next month is the 30th, which February lacks, so the 28th.
    expect(again!.suggestions.map(s => [s.kind, s.date])).toEqual([['weekly', '2027-02-06'], ['monthly', '2027-02-28']]);
    expect(again!.suggestions[0].label).toBe('Same day next week: Sat, 6 Feb');
  });

  it('puts in the date picked, and a trip keeps its length', async () => {
    const aina = await addUser(t.db, 'Aina');
    const { id } = await createEvent(t.db, aina, { title: 'Port Dickson', startDate: '2027-01-29', endDate: '2027-01-31', place: 'PD' }, now);
    const again = await planAgain(t.db, aina, id, '2027-03-05', now);
    expect(again!.values).toMatchObject({ startDate: '2027-03-05', endDate: '2027-03-07', startTime: '', endTime: '' });
    // Something that is not a date is ignored, not trusted.
    expect((await planAgain(t.db, aina, id, 'next friday', now))!.values.startDate).toBe('');
    expect((await planAgain(t.db, aina, id, '2027-02-30', now))!.values.startDate).toBe('');
  });

  it('is for people in the old event: a member can copy it, a stranger or someone only invited gets nothing', async () => {
    const { friends: [fariq], eventId } = await steamboat(1);
    expect(await planAgain(t.db, fariq, eventId, null, now)).not.toBeNull();
    const stranger = await addUser(t.db, 'Sam');
    expect(await planAgain(t.db, stranger, eventId, null, now)).toBeNull();
    const invited = await addUser(t.db, 'Wei');
    await t.db.insert(participants).values({ id: newId(), eventId, email: invited.email, userId: invited.id, role: 'guest', answer: 'invited', sendStatus: 'sent' });
    expect(await planAgain(t.db, invited, eventId, null, now)).toBeNull();
    expect(await planAgain(t.db, fariq, 'no-such-event', null, now)).toBeNull();
  });

  it("lists who could be invited again, by name, only for the old event's organiser, and leaves out who said Can't go or left", async () => {
    const { aina, friends: [fariq, mei, sam], eventId } = await steamboat(3);
    await setAnswer(t.db, mei, eventId, 'maybe');
    await setAnswer(t.db, sam, eventId, 'declined');
    const again = await planAgain(t.db, aina, eventId, null, now);
    expect(again!.people).toEqual(['Fariq', 'Mei']);
    expect(again!.peopleTotal).toBe(2);
    // A member sees nobody listed: they cannot invite on the organiser's behalf.
    expect((await planAgain(t.db, fariq, eventId, null, now))!.people).toEqual([]);
    await leaveEvent(t.db, fariq, eventId, now);
    expect((await planAgain(t.db, aina, eventId, null, now))!.people).toEqual(['Mei']);
  });
});

describe('inviteSamePeople', () => {
  it('invites those who were Going or Maybe to the new event, by email, and says how many', async () => {
    const { aina, friends: [fariq, mei, sam], eventId } = await steamboat(3);
    await setAnswer(t.db, mei, eventId, 'maybe');
    await setAnswer(t.db, sam, eventId, 'declined');
    const { id: newId_ } = await createEvent(t.db, aina, { title: 'Steamboat Night', startDate: '2027-02-06', startTime: '19:00', place: 'Haidilao SS15' }, now);
    expect(await inviteSamePeople(deps(), aina, newId_, eventId, now)).toBe(2);
    expect(sent.map(m => m.to).sort()).toEqual([fariq.email, mei.email].sort());
    expect(sent[0].subject).toContain('Steamboat Night');
    // They are invited to the new event, not in it: they still have to answer.
    expect((await participantOf(t.db, newId_, fariq)).answer).toBe('invited');
    expect(await participantOf(t.db, newId_, sam)).toBeUndefined();
  });

  it('does it once: a second round invites nobody who is already invited', async () => {
    const { aina, eventId } = await steamboat(2);
    const { id: second } = await createEvent(t.db, aina, { title: 'Again', startDate: '2027-02-06', place: 'Somewhere' }, now);
    expect(await inviteSamePeople(deps(), aina, second, eventId, now)).toBe(2);
    sent.length = 0;
    expect(await inviteSamePeople(deps(), aina, second, eventId, now)).toBe(0);
    expect(sent).toEqual([]);
  });

  it("is for the old event's organiser only, and into an event they organise", async () => {
    const { aina, friends: [fariq], eventId } = await steamboat(2);
    const { id: mine } = await createEvent(t.db, fariq, { title: 'Fariq runs this', startDate: '2027-02-06', place: 'Somewhere' }, now);
    await expect(inviteSamePeople(deps(), fariq, mine, eventId, now)).rejects.toMatchObject({ kind: 'forbidden' });
    const { id: theirs } = await createEvent(t.db, fariq, { title: 'Not Aina\'s', startDate: '2027-02-06', place: 'Somewhere' }, now);
    await expect(inviteSamePeople(deps(), aina, theirs, eventId, now)).rejects.toMatchObject({ kind: 'not_found' });
    expect(sent).toEqual([]);
  });

  it('invites one round at most: twenty', async () => {
    const aina = await addUser(t.db, 'Aina');
    const crowd = [];
    for (let i = 0; i < 23; i++) crowd.push(await addUser(t.db, `Friend ${i}`));
    const { eventId } = await eventWithMembers(t.db, aina, crowd);
    const again = await planAgain(t.db, aina, eventId, null, now);
    expect(again!.people).toHaveLength(20);
    expect(again!.peopleTotal).toBe(23);
    const { id: next } = await createEvent(t.db, aina, { title: 'Again', startDate: '2027-02-06', place: 'Somewhere' }, now);
    expect(await inviteSamePeople(deps(), aina, next, eventId, now)).toBe(20);
    expect(sent).toHaveLength(20);
    expect((await t.db.select().from(participants).where(and(eq(participants.eventId, next), eq(participants.answer, 'invited')))).length).toBe(20);
  });
});
