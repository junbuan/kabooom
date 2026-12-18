import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser } from './helpers/people';
import { listActivity } from '../../src/lib/activity';
import { activityText } from '../../src/lib/activity-copy';
import { sendAnswerByNudges } from '../../src/lib/answer-by';
import { addDateOption } from '../../src/lib/date-vote';
import { emailLog, events, participants } from '../../src/lib/db/schema';
import { cancelEvent, createEvent, getEventForUser, updateEvent } from '../../src/lib/events';
import type { Mailer, MailMessage } from '../../src/lib/mail/mailer';
import type { Notice } from '../../src/lib/notify';
import { saveProfile } from '../../src/lib/profiles';
import { newId } from '../../src/lib/ids';
import { leaveEvent } from '../../src/lib/membership';

/** An answer-by date, and the one email before it to those who haven't answered. */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

// 9 AM in Malaysia on Friday 22 January 2027: Steamboat Night (30 Jan) is a week off, and "tomorrow" is Saturday 23 January.
const now = new Date('2027-01-22T01:00:00Z');
const sent: MailMessage[] = [];
const mailer: Mailer = { kind: 'capture', async send(message) { sent.push(message); } };
const deps = () => ({ db: t.db, mailer, baseUrl: 'https://kabooom.example' });
beforeEach(() => { sent.length = 0; });

const base = { title: 'Steamboat Night', startDate: '2027-01-30', startTime: '19:00', place: 'Haidilao SS15' };

async function waiting(answerBy = '2027-01-23') {
  const aina = await addUser(t.db, 'Aina');
  const { id: eventId } = await createEvent(t.db, aina, { ...base, answerBy }, new Date('2027-01-10T04:00:00Z'));
  const fariq = await addUser(t.db, 'Fariq');
  const mei = await addUser(t.db, 'Mei');
  for (const person of [fariq, mei]) {
    await t.db.insert(participants).values({ id: newId(), eventId, email: person.email, userId: person.id, role: 'guest', answer: 'invited', sendStatus: 'sent' });
  }
  return { aina, fariq, mei, eventId };
}

describe('an answer-by date on an event', () => {
  it('is kept, and everyone invited sees it, answered or not', async () => {
    const { aina, fariq, eventId } = await waiting('2027-01-25');
    expect((await getEventForUser(t.db, aina, eventId, now)).answerBy).toBe('2027-01-25');
    expect((await getEventForUser(t.db, fariq, eventId, now)).answerBy).toBe('2027-01-25');
  });

  it('is none when left empty', async () => {
    const aina = await addUser(t.db, 'Aina');
    const { id } = await createEvent(t.db, aina, base, now);
    expect((await getEventForUser(t.db, aina, id, now)).answerBy).toBeNull();
  });

  it('is refused after the event starts, with a message beside its field', async () => {
    const aina = await addUser(t.db, 'Aina');
    await expect(createEvent(t.db, aina, { ...base, answerBy: '2027-02-01' }, now)).rejects.toMatchObject({ kind: 'validation', fields: { answerBy: "Pick a day on or before the event's start date." } });
  });

  it('can be changed and removed by editing, and a change is in Notifications but not emailed', async () => {
    const { aina, fariq, eventId } = await waiting('2027-01-25');
    await t.db.update(participants).set({ answer: 'going' }).where(eq(participants.userId, fariq.id));
    const outbox: Notice[] = [];
    await updateEvent(t.db, aina, eventId, { ...base, answerBy: '2027-01-26' }, now, outbox);
    expect(outbox).toEqual([]);
    expect((await getEventForUser(t.db, fariq, eventId, now)).answerBy).toBe('2027-01-26');
    const line = (await listActivity(t.db, fariq)).rows.find(row => row.kind === 'event_edited')!;
    expect(activityText(line, fariq.id)).toBe('Aina changed Steamboat Night: answer-by date Mon, 25 Jan → Tue, 26 Jan.');
    await updateEvent(t.db, aina, eventId, { ...base }, now, outbox);
    expect((await getEventForUser(t.db, fariq, eventId, now)).answerBy).toBeNull();
    // A change with the name too is still the email it always was.
    await updateEvent(t.db, aina, eventId, { ...base, title: 'Steamboat Supper', answerBy: '2027-01-26' }, now, outbox);
    expect(outbox).toHaveLength(1);
  });
});

describe('the nudge the day before', () => {
  it('emails each invited person with an account who has not answered, once, with the event and the day', async () => {
    const { aina, fariq, mei, eventId } = await waiting();
    expect(await sendAnswerByNudges(deps(), now)).toEqual({ emails: 2, events: 1 });
    expect(sent.map(m => m.to).sort()).toEqual([fariq.email, mei.email].sort());
    const mail = sent[0];
    expect(mail.subject).toBe('Steamboat Night: please answer by tomorrow');
    expect(mail.text).toContain('Aina would like your answer for Steamboat Night by tomorrow, Sat, 23 Jan.');
    expect(mail.text).toContain('Sat, 30 Jan · 7:00 PM · Haidilao SS15');
    expect(mail.text).toContain(`Answer: https://kabooom.example/events/${eventId}`);
    expect(mail.text).not.toContain(aina.email);
    // Written down, as sent, and never twice, however often the job runs.
    const logged = await t.db.select().from(emailLog).where(eq(emailLog.kind, 'answer_by_nudge'));
    expect(logged.map(row => row.status)).toEqual(['sent', 'sent']);
    sent.length = 0;
    expect(await sendAnswerByNudges(deps(), now)).toEqual({ emails: 0, events: 0 });
    expect(await sendAnswerByNudges(deps(), new Date(now.getTime() + 60_000))).toEqual({ emails: 0, events: 0 });
    expect(sent).toEqual([]);
  });

  it('leaves out people who answered, left, turned notice emails off, or have no account', async () => {
    const { aina, fariq, mei, eventId } = await waiting();
    const sam = await addUser(t.db, 'Sam');
    await t.db.insert(participants).values({ id: newId(), eventId, email: sam.email, userId: sam.id, role: 'guest', answer: 'invited', sendStatus: 'sent' });
    const wei = await addUser(t.db, 'Wei');
    await t.db.insert(participants).values({ id: newId(), eventId, email: wei.email, userId: wei.id, role: 'guest', answer: 'going', sendStatus: 'sent' });
    // Someone invited by email who has no account yet: nothing to send to but their invitation.
    await t.db.insert(participants).values({ id: newId(), eventId, email: 'nobody@example.com', userId: null, role: 'guest', answer: 'invited', sendStatus: 'sent' });
    await saveProfile(t.db, mei, { payDetails: '', qr: 'keep', autoReminders: true, notices: false });
    await leaveEvent(t.db, sam, eventId, now).catch(() => undefined);
    await t.db.update(participants).set({ leftAt: now, leftReason: 'left' }).where(eq(participants.userId, sam.id));
    expect(await sendAnswerByNudges(deps(), now)).toEqual({ emails: 1, events: 1 });
    expect(sent.map(m => m.to)).toEqual([fariq.email]);
    expect(aina.id).toBeTruthy();
  });

  it('is for the day before only: not today, not later, not an event with no answer-by date', async () => {
    const { eventId } = await waiting('2027-01-24');
    expect(await sendAnswerByNudges(deps(), now)).toEqual({ emails: 0, events: 0 });
    await t.db.update(events).set({ answerBy: '2027-01-22' }).where(eq(events.id, eventId));
    expect(await sendAnswerByNudges(deps(), now)).toEqual({ emails: 0, events: 0 });
    await t.db.update(events).set({ answerBy: null }).where(eq(events.id, eventId));
    expect(await sendAnswerByNudges(deps(), now)).toEqual({ emails: 0, events: 0 });
    await t.db.update(events).set({ answerBy: '2027-01-23' }).where(eq(events.id, eventId));
    expect(await sendAnswerByNudges(deps(), now)).toEqual({ emails: 2, events: 1 });
  });

  it('skips a cancelled event, one already over, and one whose date is still being voted on', async () => {
    const first = await waiting();
    await cancelEvent(t.db, first.aina, first.eventId, now);
    expect(await sendAnswerByNudges(deps(), now)).toEqual({ emails: 0, events: 0 });

    const second = await waiting();
    await t.db.update(events).set({ startsAt: new Date('2027-01-20T11:00:00Z') }).where(eq(events.id, second.eventId));
    expect(await sendAnswerByNudges(deps(), now)).toEqual({ emails: 0, events: 0 });

    const third = await waiting();
    await addDateOption(t.db, third.aina, third.eventId, { startDate: '2027-02-06', startTime: '', endDate: '', endTime: '' }, now);
    expect(await sendAnswerByNudges(deps(), now)).toEqual({ emails: 0, events: 0 });
    expect(sent).toEqual([]);
  });

  it('counts a failed email as not sent, and tries that person again next time', async () => {
    await waiting();
    const broken: Mailer = { kind: 'capture', async send() { throw new Error('SMTP is down'); } };
    expect(await sendAnswerByNudges({ ...deps(), mailer: broken }, now)).toEqual({ emails: 0, events: 0 });
    const logged = await t.db.select().from(emailLog).where(eq(emailLog.kind, 'answer_by_nudge'));
    expect(logged.length).toBeGreaterThanOrEqual(2);
    expect(logged.every(row => row.status === 'failed' || row.status === 'sent')).toBe(true);
    expect(await sendAnswerByNudges(deps(), now)).toMatchObject({ events: 1 });
  });
});
