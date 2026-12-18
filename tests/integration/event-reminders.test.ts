import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, eventWithMembers } from './helpers/people';
import { activity, emailLog, eventDateOptions, events, participants } from '../../src/lib/db/schema';
import { listActivity } from '../../src/lib/activity';
import { activityText } from '../../src/lib/activity-copy';
import { sendEventReminders, GOING_LISTED, type EventReminderDeps } from '../../src/lib/event-reminders';
import { createCaptureMailer, readCaptured } from '../../src/lib/mail/capture';
import type { Mailer } from '../../src/lib/mail/mailer';
import { getProfile, saveProfile } from '../../src/lib/profiles';
import { newId } from '../../src/lib/ids';
import type { SessionUser } from '../../src/lib/session';

/** The email the day before an event: the daily job, at 9 AM Malaysian time, emails everyone going or maybe going to what starts tomorrow. */

let t: TestDb;
let dir: string;
let deps: EventReminderDeps;
beforeEach(async () => {
  t = await createTestDb();
  dir = await mkdtemp(join(tmpdir(), 'kabooom-event-reminders-'));
  deps = { db: t.db, mailer: createCaptureMailer(dir), baseUrl: 'http://localhost:4329' };
});
afterEach(async () => { await t.drop(); });

// 9 AM in Malaysia on Friday 29 January 2027: Steamboat Night (the helpers' event) is tomorrow, Saturday 30 January, at 7 PM.
const now = new Date('2027-01-29T01:00:00Z');
const sent = async () => readCaptured(dir);
const answerOf = (participantId: string, answer: string) => t.db.update(participants).set({ answer }).where(eq(participants.id, participantId));

async function steamboat(extra = 2) {
  const aina = await addUser(t.db, 'Aina');
  const friends: SessionUser[] = [];
  for (let i = 0; i < extra; i++) friends.push(await addUser(t.db, ['Fariq', 'Mei', 'Sam', 'Wei', 'Jun Hao'][i] ?? `Friend ${i}`));
  const { eventId, pid } = await eventWithMembers(t.db, aina, friends);
  return { aina, friends, eventId, pid };
}

describe('the day-before email', () => {
  it("emails everyone going, with when, where, a map link and who is going", async () => {
    const { aina, friends: [fariq, mei], eventId } = await steamboat();
    expect(await sendEventReminders(deps, now)).toEqual({ emails: 3, events: 1 });
    const mails = await sent();
    expect(mails.map(mail => mail.to).sort()).toEqual([aina.email, fariq.email, mei.email].sort());
    const mail = mails.find(m => m.to === fariq.email)!;
    expect(mail.subject).toBe('Tomorrow: Steamboat Night, 7:00 PM');
    expect(mail.text).toContain('Tomorrow: Steamboat Night');
    expect(mail.text).toContain('When: Sat, 30 Jan · 7:00 PM');
    expect(mail.text).toContain('Where: Haidilao SS15');
    expect(mail.text).toContain('Map: https://www.google.com/maps/search/?api=1&query=Haidilao%20SS15');
    expect(mail.text).toContain('Going (3): Aina, Fariq, Mei');
    expect(mail.text).toContain(`View event: http://localhost:4329/events/${eventId}`);
    // Muting stops this email, so it says how, with a link to the event page's Mute button.
    expect(mail.text).toContain(`Mute this event to stop its emails: http://localhost:4329/events/${eventId}#mute`);
    expect(mail.text).toContain('Turn these emails off on your Account page: http://localhost:4329/account');
    expect(mail.html).toContain('href="https://www.google.com/maps/search/?api=1&amp;query=Haidilao%20SS15"');
    expect(mail.html).toContain('Going (3)');
  });

  it('puts in the plan, and cuts a long one', async () => {
    const { eventId } = await steamboat(1);
    await t.db.update(events).set({ description: 'Meet at the lobby.\nBring a jacket: it is cold inside.' }).where(eq(events.id, eventId));
    await sendEventReminders(deps, now);
    expect((await sent())[0].text).toContain('Plan:\nMeet at the lobby.\nBring a jacket: it is cold inside.');

    await t.db.delete(emailLog);
    await t.db.update(events).set({ description: `${'Bring snacks. '.repeat(80)}THE END` }).where(eq(events.id, eventId));
    await sendEventReminders(deps, now);
    const text = (await sent()).at(-1)!.text;
    expect(text).toContain('(The rest is on the event page.)');
    expect(text).not.toContain('THE END');
  });

  it('asks someone who said Maybe whether that has changed, and leaves out people who are not going', async () => {
    const { friends: [fariq, mei, sam, wei], pid, eventId } = await steamboat(4);
    await answerOf(pid(fariq), 'maybe');
    await answerOf(pid(mei), 'declined');
    // Invited but not answered, and left the event: nobody to remind.
    await answerOf(pid(sam), 'invited');
    await t.db.update(participants).set({ leftAt: now, leftReason: 'left' }).where(eq(participants.id, pid(wei)));
    await t.db.insert(participants).values({ id: newId(), eventId, email: 'nobody@example.com', role: 'guest', answer: 'going' });
    const result = await sendEventReminders(deps, now);
    const mails = await sent();
    expect(mails.map(mail => mail.to).sort()).toEqual([expect.stringContaining('aina'), fariq.email].sort());
    expect(result.emails).toBe(2);
    expect(mails.find(mail => mail.to === fariq.email)!.text).toContain('You answered Maybe. If your plans have changed, tell your friends:');
    // The Maybe isn't counted as going.
    expect(mails.find(mail => mail.to === fariq.email)!.text).toContain('Going (1): Aina');
  });

  it("is sent once: a second run, or two at once, reminds nobody twice", async () => {
    await steamboat();
    expect((await sendEventReminders(deps, now)).emails).toBe(3);
    expect(await sendEventReminders(deps, now)).toEqual({ emails: 0, events: 0 });
    expect(await sent()).toHaveLength(3);

    await t.db.delete(emailLog);
    await t.db.delete(activity);
    const [a, b] = await Promise.all([sendEventReminders(deps, now), sendEventReminders(deps, now)]);
    expect(a.emails + b.emails).toBe(3);
    const logged = await t.db.select().from(emailLog).where(eq(emailLog.kind, 'event_reminder'));
    expect(logged).toHaveLength(3);
    expect(logged.every(row => row.status === 'sent')).toBe(true);
  });

  it('leaves out whoever turned it off on their Account page, and the others still get it', async () => {
    const { friends: [fariq, mei] } = await steamboat();
    await saveProfile(t.db, fariq, { payDetails: '', qr: 'keep', autoReminders: true, eventReminders: false });
    expect((await getProfile(t.db, fariq.id)).eventReminders).toBe(false);
    expect((await getProfile(t.db, mei.id)).eventReminders).toBe(true);
    await sendEventReminders(deps, now);
    expect((await sent()).map(mail => mail.to)).not.toContain(fariq.email);
    expect((await sent()).map(mail => mail.to)).toContain(mei.email);
    // It can be turned back on, and a later event reaches them: the switch keeps nothing else.
    await saveProfile(t.db, fariq, { payDetails: '', qr: 'keep', autoReminders: true, eventReminders: true });
    expect((await getProfile(t.db, fariq.id)).eventReminders).toBe(true);
    // Saving without saying leaves it as it was.
    await saveProfile(t.db, fariq, { payDetails: '', qr: 'keep', autoReminders: true });
    expect((await getProfile(t.db, fariq.id)).eventReminders).toBe(true);
  });

  it('skips an event that is cancelled, still being voted on, or not tomorrow', async () => {
    const { eventId } = await steamboat(1);
    await t.db.update(events).set({ cancelledAt: now }).where(eq(events.id, eventId));
    expect(await sendEventReminders(deps, now)).toEqual({ emails: 0, events: 0 });
    await t.db.update(events).set({ cancelledAt: null }).where(eq(events.id, eventId));
    await t.db.insert(eventDateOptions).values({ id: newId(), eventId, startsAt: new Date('2027-01-30T11:00:00Z') });
    expect(await sendEventReminders(deps, now)).toEqual({ emails: 0, events: 0 });
    await t.db.delete(eventDateOptions);
    // Today, the day after tomorrow, or last week.
    for (const startsAt of ['2027-01-29T11:00:00Z', '2027-01-31T11:00:00Z', '2027-01-22T11:00:00Z']) {
      await t.db.update(events).set({ startsAt: new Date(startsAt) }).where(eq(events.id, eventId));
      expect(await sendEventReminders(deps, now), startsAt).toEqual({ emails: 0, events: 0 });
    }
    expect(await sent()).toEqual([]);
    // Tomorrow by the Malaysian clock: 00:30 tomorrow is 16:30 UTC today, and 23:30 is 15:30 UTC tomorrow.
    for (const startsAt of ['2027-01-29T16:30:00Z', '2027-01-30T15:30:00Z']) {
      await t.db.delete(emailLog);
      await t.db.update(events).set({ startsAt: new Date(startsAt) }).where(eq(events.id, eventId));
      expect((await sendEventReminders(deps, now)).emails, startsAt).toBe(2);
    }
  });

  it('says a trip over several days starts tomorrow, and leaves the time of day out of the subject for an all-day event', async () => {
    const { eventId } = await steamboat(1);
    await t.db.update(events).set({ allDay: true, startsAt: new Date('2027-01-29T16:00:00Z'), endsAt: new Date('2027-01-31T16:00:00Z') }).where(eq(events.id, eventId));
    await sendEventReminders(deps, now);
    const mail = (await sent())[0];
    expect(mail.subject).toBe('Tomorrow: Steamboat Night');
    expect(mail.text).toContain('When: Sat, 30 Jan – Mon, 1 Feb');
  });

  it('lists the first ten going and counts the rest', async () => {
    const { eventId } = await steamboat(0);
    for (let i = 1; i <= 14; i++) {
      const friend = await addUser(t.db, `Friend ${String(i).padStart(2, '0')}`);
      await t.db.insert(participants).values({
        id: newId(), eventId, email: friend.email, userId: friend.id, role: 'guest', answer: 'going', invitedAt: new Date(now.getTime() + i * 1000),
      });
    }
    await sendEventReminders(deps, now);
    const text = (await sent())[0].text;
    expect(GOING_LISTED).toBe(10);
    expect(text).toContain('Going (15): Aina, Friend 01, Friend 02, Friend 03, Friend 04, Friend 05, Friend 06, Friend 07, Friend 08, Friend 09 and 5 more');
  });

  it("writes a notification for each person, once the email has gone", async () => {
    const { friends: [fariq] } = await steamboat();
    await sendEventReminders(deps, now);
    const rows = (await listActivity(t.db, fariq)).rows.filter(row => row.kind === 'event_reminder');
    expect(rows).toHaveLength(1);
    expect(activityText(rows[0], fariq.id)).toBe('Steamboat Night is tomorrow: Sat, 30 Jan · 7:00 PM.');
    expect(rows[0].actorUserId).toBeNull();
  });

  it("marks an email that couldn't go as failed, writes no notification, and lets a later run try again", async () => {
    const { friends: [fariq] } = await steamboat(1);
    const down: Mailer = { kind: 'capture', send: async () => { throw new Error('mail is down'); } };
    expect(await sendEventReminders({ ...deps, mailer: down }, now)).toEqual({ emails: 0, events: 0 });
    const failed = await t.db.select().from(emailLog).where(eq(emailLog.kind, 'event_reminder'));
    expect(failed).toHaveLength(2);
    expect(failed.every(row => row.status === 'failed' && row.error === 'mail is down')).toBe(true);
    expect((await listActivity(t.db, fariq)).rows.filter(row => row.kind === 'event_reminder')).toEqual([]);
    // Mail is back: the same day's next run sends it.
    expect(await sendEventReminders(deps, now)).toEqual({ emails: 2, events: 1 });
    const rows = await t.db.select().from(emailLog).where(and(eq(emailLog.kind, 'event_reminder'), eq(emailLog.status, 'sent')));
    expect(rows).toHaveLength(2);
  });

  it('reminds a person of each event on its own, even two the same day', async () => {
    const { aina, eventId } = await steamboat(0);
    const second = await eventWithMembers(t.db, aina, [], 'Supper');
    expect(second.eventId).not.toBe(eventId);
    expect(await sendEventReminders(deps, now)).toEqual({ emails: 2, events: 2 });
  });
});
