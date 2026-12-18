import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { listActivity, type ActivityKind } from '../../src/lib/activity';
import { getBillForUser } from '../../src/lib/bills/read';
import { closeBill, confirmPaid, markIPaid } from '../../src/lib/bills/settle';
import { addDateOption, pickDate, removeDateOption, setCanMake } from '../../src/lib/date-vote';
import { events, participants } from '../../src/lib/db/schema';
import { createEvent, eventAudience, setAnswer, updateEvent } from '../../src/lib/events';
import { newId } from '../../src/lib/ids';
import { inviteByEmail } from '../../src/lib/invites';
import { joinByLink, resetJoinLink } from '../../src/lib/join-links';
import { leaveEvent } from '../../src/lib/membership';
import { createCaptureMailer } from '../../src/lib/mail/capture';
import type { SessionUser } from '../../src/lib/session';

/** Event activity (spec §6.6): event changes go to the organiser; answers to the person and the organiser. */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const now = new Date('2026-11-15T04:00:00Z');
const lines = async (who: SessionUser, ...kinds: ActivityKind[]) =>
  (await listActivity(t.db, who)).rows.filter(row => kinds.length === 0 || kinds.includes(row.kind)).map(row => [row.kind, row.details]);
/** An invitation to `who` that hasn't been answered yet. */
const invite = (eventId: string, who: SessionUser) =>
  t.db.insert(participants).values({ id: newId(), eventId, email: who.email, userId: who.id, role: 'guest', answer: 'invited', sendStatus: 'sent' });
const joinToken = async (eventId: string) => (await t.db.select({ token: events.joinToken }).from(events).where(eq(events.id, eventId)))[0].token;

describe('event activity', () => {
  // Review #1: a friend was never told the place had changed.
  it('records creating an event for the organiser, and editing it for everyone in it', async () => {
    const [aina, fariq, sam] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Sam')];
    const { id: eventId } = await createEvent(t.db, aina, { title: 'Steamboat Night', startDate: '2027-01-30', startTime: '19:00', place: 'Haidilao SS15' }, now);
    await t.db.insert(participants).values({ id: newId(), eventId, email: fariq.email, userId: fariq.id, role: 'guest', answer: 'going', sendStatus: 'sent' });
    // Sam has been invited and has an account, so can see the event's title, date and place: he hears too.
    await invite(eventId, sam);
    const edited = { title: 'Steamboat Night', startDate: '2027-02-06', startTime: '19:00', place: 'Sunway Pyramid' };
    await updateEvent(t.db, aina, eventId, edited, now);
    await updateEvent(t.db, aina, eventId, edited, now);
    const changes = [
      { field: 'when', from: 'Sat, 30 Jan 2027 · 7:00 PM', to: 'Sat, 6 Feb 2027 · 7:00 PM' },
      { field: 'place', from: 'Haidilao SS15', to: 'Sunway Pyramid' },
    ];
    expect(await lines(aina, 'event_created', 'event_edited')).toEqual([
      ['event_edited', expect.objectContaining({ eventTitle: 'Steamboat Night', changes })],
      ['event_created', expect.objectContaining({ eventTitle: 'Steamboat Night' })],
    ]);
    // Editing again with nothing changed says nothing, to anyone.
    expect(await lines(fariq)).toEqual([['event_edited', expect.objectContaining({ eventTitle: 'Steamboat Night', actorName: 'Aina', changes })]]);
    expect(await lines(sam)).toEqual([['event_edited', expect.objectContaining({ changes })]]);
  });

  it('does not tell someone who has left, or an invitation with no account behind it', async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    await leaveEvent(t.db, mei, eventId, now);
    // Someone invited by email who has never signed in: a row with an address and no account.
    await t.db.insert(participants).values({ id: newId(), eventId, email: 'nobody@example.com', userId: null, role: 'guest', answer: 'invited', sendStatus: 'sent' });
    await updateEvent(t.db, aina, eventId, { title: 'Steamboat Night', startDate: '2027-01-30', startTime: '19:00', place: 'Sunway Pyramid' }, now);
    expect(await lines(fariq, 'event_edited')).toHaveLength(1);
    expect(await lines(mei, 'event_edited')).toHaveLength(0);
    expect(await eventAudience(t.db, eventId)).toHaveLength(2);
  });

  it('records answers for the person and the organiser', async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const { eventId } = await eventWithMembers(t.db, aina, []);
    await invite(eventId, fariq);
    await setAnswer(t.db, fariq, eventId, 'going', now);
    await setAnswer(t.db, fariq, eventId, 'maybe', now);
    // Answering the same again changes nothing, so it says nothing.
    await setAnswer(t.db, fariq, eventId, 'maybe', now);
    expect(await lines(fariq, 'answered')).toEqual([
      ['answered', expect.objectContaining({ answer: 'maybe', previous: 'going', actorName: 'Fariq', eventTitle: 'Steamboat Night' })],
      ['answered', expect.objectContaining({ answer: 'going', previous: 'invited' })],
    ]);
    expect(await lines(aina, 'answered')).toEqual(await lines(fariq, 'answered'));
    await joinByLink(t.db, mei, await joinToken(eventId), 'maybe', now);
    expect(await lines(mei, 'answered')).toEqual([['answered', expect.objectContaining({ answer: 'maybe', previous: 'invited', via: 'link', actorName: 'Mei' })]]);
    expect((await lines(aina, 'answered'))[0]).toEqual(['answered', expect.objectContaining({ actorName: 'Mei', via: 'link' })]);
  });

  it("keeps an invited person's log to the invitation", async () => {
    const [aina, fariq, sam] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Sam')];
    const { eventId } = await eventWithMembers(t.db, aina, []);
    const deps = { db: t.db, mailer: createCaptureMailer(await mkdtemp(join(tmpdir(), 'kabooom-activity-'))), baseUrl: 'http://localhost:4329' };
    await inviteByEmail(deps, aina, eventId, `${sam.email}, nobody-${eventId.toLowerCase()}@example.com`, now);
    expect(await lines(aina, 'invited')).toEqual([['invited', expect.objectContaining({ count: 2, actorName: 'Aina', eventTitle: 'Steamboat Night' })]]);
    expect(await lines(sam)).toEqual([['invited', expect.objectContaining({ count: 2, actorName: 'Aina' })]]);
    await invite(eventId, fariq);
    await setAnswer(t.db, fariq, eventId, 'going', now);
    expect(await lines(sam)).toHaveLength(1);
    // Nor do the event's bills and payments reach Sam: adding, closing, paying and confirming.
    const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '40' });
    await closeBill(t.db, aina, billId);
    await markIPaid(t.db, fariq, billId);
    const fariqsKey = (await getBillForUser(t.db, aina, billId)).people.find(person => person.name === 'Fariq')!.key;
    await confirmPaid(t.db, aina, billId, fariqsKey);
    expect(await lines(aina, 'payment_confirmed')).toHaveLength(1);
    expect(await lines(sam)).toHaveLength(1);
  });

  it('records the date vote and a new invite link for the organiser, and tells the others what concerns them', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    const day = (startDate: string) => ({ startDate, startTime: '', endDate: '', endTime: '' });
    const first = await addDateOption(t.db, aina, eventId, day('2027-03-06'), now);
    await removeDateOption(t.db, aina, eventId, first.id);
    const second = await addDateOption(t.db, aina, eventId, day('2027-03-13'), now);
    await pickDate(t.db, aina, eventId, second.id);
    await resetJoinLink(t.db, aina, eventId);
    expect(await lines(aina, 'date_option_added', 'date_option_removed', 'date_picked', 'link_reset')).toEqual([
      ['link_reset', expect.objectContaining({ eventTitle: 'Steamboat Night' })],
      ['date_picked', expect.objectContaining({ when: 'Sat, 13 Mar 2027' })],
      ['date_option_added', expect.objectContaining({ when: 'Sat, 13 Mar 2027' })],
      ['date_option_removed', expect.objectContaining({ when: 'Sat, 6 Mar 2027' })],
      ['date_option_added', expect.objectContaining({ when: 'Sat, 6 Mar 2027' })],
    ]);
    // Fariq hears of each date offered, and the one picked; the new invite link is the organiser's business. He hadn't ticked the
    // date that was taken back, so nothing about it concerns him.
    expect(await lines(fariq)).toEqual([
      ['date_picked', expect.objectContaining({ when: 'Sat, 13 Mar 2027', actorName: 'Aina' })],
      ['date_option_added', expect.objectContaining({ when: 'Sat, 13 Mar 2027' })],
      ['date_option_added', expect.objectContaining({ when: 'Sat, 6 Mar 2027' })],
    ]);
  });

  it('tells someone their date was taken out of the vote only if they had ticked it', async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const day = (startDate: string) => ({ startDate, startTime: '', endDate: '', endTime: '' });
    const option = await addDateOption(t.db, aina, eventId, day('2027-03-06'), now);
    await setCanMake(t.db, fariq, eventId, option.id, true);
    await removeDateOption(t.db, aina, eventId, option.id, now);
    expect(await lines(fariq, 'date_option_removed')).toEqual([['date_option_removed', expect.objectContaining({ when: 'Sat, 6 Mar 2027', actorName: 'Aina' })]]);
    expect(await lines(mei, 'date_option_removed')).toEqual([]);
    expect(await lines(aina, 'date_option_removed')).toHaveLength(1);
  });

  it('writes one line for an answer sent twice at once, and a racing second answer as a change', async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const { eventId } = await eventWithMembers(t.db, aina, []);
    await invite(eventId, fariq);
    await invite(eventId, mei);
    // Warm the pool, so the two calls below really run side by side on connections of their own.
    await Promise.all([listActivity(t.db, aina), listActivity(t.db, fariq), listActivity(t.db, mei)]);
    await Promise.all([setAnswer(t.db, fariq, eventId, 'going', now), setAnswer(t.db, fariq, eventId, 'going', now)]);
    expect(await lines(fariq, 'answered')).toHaveLength(1);
    expect((await lines(aina, 'answered')).filter(([, d]) => (d as { actorName: string }).actorName === 'Fariq')).toHaveLength(1);
    await Promise.all([setAnswer(t.db, mei, eventId, 'going', now), setAnswer(t.db, mei, eventId, 'maybe', now)]);
    const [second, first] = (await lines(mei, 'answered')).map(([, d]) => d as { answer: string; previous: string });
    expect(first.previous).toBe('invited');
    expect(second.previous).toBe(first.answer);
  });
});
