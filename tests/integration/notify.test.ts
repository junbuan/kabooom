import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { memberKey } from '../../src/lib/bills/access';
import { closeBill, markIPaid } from '../../src/lib/bills/settle';
import { enterMeal, sendBack } from '../../src/lib/bills/write';
import { addDateOption, pickDate } from '../../src/lib/date-vote';
import { emailLog, participants } from '../../src/lib/db/schema';
import { leaveEvent } from '../../src/lib/membership';
import { updateEvent } from '../../src/lib/events';
import { newId } from '../../src/lib/ids';
import type { Mailer, MailMessage } from '../../src/lib/mail/mailer';
import { deliverNotices, type Notice } from '../../src/lib/notify';
import { saveProfile } from '../../src/lib/profiles';

/** Emails about what changes someone's plans or money (review #1): who is told, who is not, and that it never breaks the change. */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const now = new Date('2026-11-15T04:00:00Z');
const day = (startDate: string) => ({ startDate, startTime: '', endDate: '', endTime: '' });
const sent: MailMessage[] = [];
const mailer: Mailer = { kind: 'capture', async send(message) { sent.push(message); } };
const broken: Mailer = { kind: 'capture', async send() { throw new Error('SMTP is down'); } };
const deps = (using: Mailer = mailer) => ({ db: t.db, mailer: using, baseUrl: 'https://kabooom.example' });
beforeEach(() => { sent.length = 0; });
const to = () => sent.map(message => message.to).sort();

describe('what the rules say should be emailed', () => {
  it('an event changed in its name, date or place goes to everyone in it; a change to the plan alone goes to nobody', async () => {
    const [aina, fariq, sam] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Sam')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    await t.db.insert(participants).values({ id: newId(), eventId, email: sam.email, userId: sam.id, role: 'guest', answer: 'invited', sendStatus: 'sent' });
    const outbox: Notice[] = [];
    const same = { title: 'Steamboat Night', startDate: '2027-01-30', startTime: '19:00', place: 'Haidilao SS15' };
    await updateEvent(t.db, aina, eventId, { ...same, plan: 'Bring snacks' }, now, outbox);
    expect(outbox).toEqual([]);
    await updateEvent(t.db, aina, eventId, { ...same, plan: 'Bring snacks', place: 'Sunway Pyramid' }, now, outbox);
    expect(outbox).toEqual([expect.objectContaining({
      kind: 'event_changed', eventId, actorUserId: aina.id, actorName: 'Aina', eventTitle: 'Steamboat Night',
      changes: [{ field: 'place', from: 'Haidilao SS15', to: 'Sunway Pyramid' }],
    })]);
    expect([...outbox[0].to].sort()).toEqual([aina.id, fariq.id, sam.id].sort());
  });

  it('a date picked goes to everyone in the event', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    const option = await addDateOption(t.db, aina, eventId, day('2027-03-06'), now);
    const outbox: Notice[] = [];
    await pickDate(t.db, aina, eventId, option.id, now, outbox);
    expect(outbox).toEqual([expect.objectContaining({ kind: 'date_picked', when: 'Sat, 6 Mar 2027', actorUserId: aina.id })]);
    expect([...outbox[0].to].sort()).toEqual([aina.id, fariq.id].sort());
  });

  it('a bill closed goes to each person who owes, with what they owe, and not to the payer', async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '30', description: 'Boba' });
    const outbox: Notice[] = [];
    await closeBill(t.db, aina, billId, outbox);
    expect(outbox).toEqual([expect.objectContaining({
      kind: 'bill_closed', billId, billDescription: 'Boba', payerName: 'Aina', payerUserId: aina.id, amounts: { [fariq.id]: 1000, [mei.id]: 1000 },
    })]);
    expect([...outbox[0].to].sort()).toEqual([fariq.id, mei.id].sort());
  });

  it('a bill nobody owes anything on says nothing', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq]);
    const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '30' });
    const { markNotOnBill } = await import('../../src/lib/bills/write');
    await markNotOnBill(t.db, aina, billId, memberKey(pid(fariq)));
    const outbox: Notice[] = [];
    await closeBill(t.db, aina, billId, outbox);
    expect(outbox).toEqual([]);
  });

  it('"I\'ve paid" goes to the payer, and a meal sent back to the person it was sent back to', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq]);
    const closed = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '20', description: 'Boba' });
    await closeBill(t.db, aina, closed);
    const paid: Notice[] = [];
    await markIPaid(t.db, fariq, closed, paid);
    expect(paid).toEqual([expect.objectContaining({ kind: 'said_paid', actorUserId: fariq.id, amountSen: 1000, to: [aina.id], billDescription: 'Boba' })]);

    const open = await billFor(t.db, aina, eventId, { description: 'Karaoke' });
    await enterMeal(t.db, fariq, open, '30');
    const back: Notice[] = [];
    await sendBack(t.db, aina, open, memberKey(pid(fariq)), 3000, 'you also had the drink', back);
    expect(back).toEqual([expect.objectContaining({ kind: 'meal_sent_back', to: [fariq.id], note: 'you also had the drink', billDescription: 'Karaoke' })]);
  });
});

describe('deliverNotices', () => {
  const base = (people: { id: string }[], eventId: string, actorId: string, actorName: string) => ({
    eventId, actorUserId: actorId, actorName, eventTitle: 'Steamboat Night', to: people.map(person => person.id),
  });

  it('emails everyone but the person who made the change, once each, and logs it', async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    await deliverNotices(deps(), [{ ...base([aina, fariq, mei, fariq], eventId, aina.id, 'Aina'), kind: 'date_picked', when: 'Sat, 6 Mar 2027' }]);
    expect(to()).toEqual([fariq.email, mei.email].sort());
    expect(sent[0].subject).toBe('Steamboat Night: the date is Sat, 6 Mar 2027');
    expect(sent[0].text).toContain('https://kabooom.example/events/' + eventId);
    expect(sent[0].text).toContain('Turn these emails off on your Account page: https://kabooom.example/account');

    const log = await t.db.select().from(emailLog).where(eq(emailLog.participantId, pid(fariq)));
    expect(log).toEqual([expect.objectContaining({ kind: 'notice', toEmail: fariq.email, sentBy: aina.id, status: 'sent', error: null })]);
  });

  it('leaves out anyone who turned these emails off, and tells the rest', async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    await saveProfile(t.db, mei, { payDetails: '', qr: 'keep', autoReminders: true, notices: false });
    await deliverNotices(deps(), [{ ...base([fariq, mei], eventId, aina.id, 'Aina'), kind: 'event_cancelled' }]);
    expect(to()).toEqual([fariq.email]);
  });

  it('writes the amount each person owes, and how to pay, into their own email', async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    await saveProfile(t.db, aina, { payDetails: 'DuitNow 012-345 6789', qr: 'keep', autoReminders: true });
    await deliverNotices(deps(), [{
      ...base([fariq, mei], eventId, aina.id, 'Aina'), kind: 'bill_closed', billId: 'b1', billDescription: 'Boba', payerName: 'Aina', payerUserId: aina.id,
      amounts: { [fariq.id]: 1000, [mei.id]: 2500 },
    }]);
    const byRecipient = new Map(sent.map(message => [message.to, message]));
    expect(byRecipient.get(fariq.email)!.subject).toBe('Boba: you owe RM 10.00');
    expect(byRecipient.get(mei.email)!.subject).toBe('Boba: you owe RM 25.00');
    expect(byRecipient.get(mei.email)!.text).toContain('How to pay Aina: DuitNow 012-345 6789');
  });

  it('never throws when the mail server is down: the failure is logged, and that is all', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq]);
    await expect(deliverNotices(deps(broken), [{ ...base([fariq], eventId, aina.id, 'Aina'), kind: 'event_cancelled' }])).resolves.toBeUndefined();
    const log = await t.db.select().from(emailLog).where(eq(emailLog.participantId, pid(fariq)));
    expect(log).toEqual([expect.objectContaining({ kind: 'notice', status: 'failed', error: 'SMTP is down' })]);
  });

  it('never throws when it cannot even look people up', async () => {
    await expect(deliverNotices({ ...deps(), db: undefined as never }, [{
      eventId: 'e', actorUserId: 'a', actorName: 'A', eventTitle: 'T', to: ['x'], kind: 'event_cancelled',
    }])).resolves.toBeUndefined();
  });

  it('says nothing when there is nobody to tell', async () => {
    const aina = await addUser(t.db, 'Aina');
    const { eventId } = await eventWithMembers(t.db, aina, []);
    await deliverNotices(deps(), [{ ...base([aina], eventId, aina.id, 'Aina'), kind: 'event_cancelled' }, { ...base([], eventId, aina.id, 'Aina'), kind: 'event_cancelled' }]);
    expect(sent).toEqual([]);
  });

  it('offers a member a link to mute the event in news muting would silence; not someone only invited, and never in a cancellation', async () => {
    const [aina, fariq, sam] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Sam')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    // Sam is invited, with an account, and hasn't answered: told about the event's news, but has no Mute button to press.
    await t.db.insert(participants).values({ id: newId(), eventId, email: sam.email, userId: sam.id, role: 'guest', answer: 'invited', sendStatus: 'sent' });
    const muteLink = `https://kabooom.example/events/${eventId}#mute`;
    await deliverNotices(deps(), [{ ...base([fariq, sam], eventId, aina.id, 'Aina'), kind: 'update_posted', body: 'Bring cash.' }]);
    const byRecipient = new Map(sent.map(message => [message.to, message]));
    expect(byRecipient.get(fariq.email)!.text).toContain(`Mute this event to stop its emails: ${muteLink}`);
    expect(byRecipient.get(fariq.email)!.html).toContain(`href="${muteLink}"`);
    expect(byRecipient.get(sam.email)!.text).toContain('Bring cash.');
    expect(byRecipient.get(sam.email)!.text).not.toContain('Mute');

    sent.length = 0;
    await deliverNotices(deps(), [
      { ...base([fariq], eventId, aina.id, 'Aina'), kind: 'event_cancelled' },
      { ...base([fariq], eventId, aina.id, 'Aina'), kind: 'date_picked', when: 'Sat, 6 Mar 2027' },
    ]);
    expect(sent.find(message => message.subject === 'Steamboat Night was cancelled')!.text).not.toContain('Mute');
    expect(sent.find(message => message.subject === 'Steamboat Night: the date is Sat, 6 Mar 2027')!.text).toContain(muteLink);
  });

  it('does not email someone who has left the event, because the rules never name them', async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    await leaveEvent(t.db, mei, eventId, now);
    const outbox: Notice[] = [];
    await updateEvent(t.db, aina, eventId, { title: 'Steamboat Night', startDate: '2027-01-30', startTime: '19:00', place: 'Sunway Pyramid' }, now, outbox);
    await deliverNotices(deps(), outbox);
    expect(to()).toEqual([fariq.email]);
  });
});
