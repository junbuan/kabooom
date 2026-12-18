import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, eventWithMembers } from './helpers/people';
import { countUnread, listActivity } from '../../src/lib/activity';
import { eventUpdates, events, participants } from '../../src/lib/db/schema';
import { cancelEvent, setMuted } from '../../src/lib/events';
import { leaveEvent } from '../../src/lib/membership';
import type { Mailer, MailMessage } from '../../src/lib/mail/mailer';
import { deliverNotices, type Notice } from '../../src/lib/notify';
import { saveProfile } from '../../src/lib/profiles';
import { listUpdates, postUpdate, UPDATE_MAX, UPDATES_PER_DAY } from '../../src/lib/updates';
import { newId } from '../../src/lib/ids';

/** "Post an update": the organiser tells everyone in an event something new. It is kept, shown, and emailed. */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const now = new Date('2027-01-20T04:00:00Z');
const sent: MailMessage[] = [];
const mailer: Mailer = { kind: 'capture', async send(message) { sent.push(message); } };
beforeEach(() => { sent.length = 0; });

async function trio() {
  const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
  const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
  return { aina, fariq, mei, eventId };
}

describe('posting an update', () => {
  it('keeps it, newest first, with who posted it and when', async () => {
    const { aina, eventId } = await trio();
    await postUpdate(t.db, aina, eventId, 'We meet at the lobby at 6:45.', now);
    await postUpdate(t.db, aina, eventId, '  Bring a jacket.\r\n\r\n\r\n\r\nIt is cold inside.  ', new Date(now.getTime() + 60_000));
    const updates = await listUpdates(t.db, eventId);
    expect(updates.map(update => update.body)).toEqual(['Bring a jacket.\n\nIt is cold inside.', 'We meet at the lobby at 6:45.']);
    expect(updates[0]).toMatchObject({ authorName: 'Aina', createdAt: new Date(now.getTime() + 60_000) });
  });

  it("tells everyone in the event in Notifications, the organiser's own line already read, and hands the email to the outbox", async () => {
    const { aina, fariq, mei, eventId } = await trio();
    const outbox: Notice[] = [];
    await postUpdate(t.db, aina, eventId, 'We meet at the lobby at 6:45.', now, outbox);
    for (const person of [fariq, mei]) {
      const lines = (await listActivity(t.db, person)).rows.filter(row => row.kind === 'update_posted');
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({ eventId, actorUserId: aina.id, readAt: null, details: { actorName: 'Aina', eventTitle: 'Steamboat Night', note: 'We meet at the lobby at 6:45.' } });
    }
    const own = (await listActivity(t.db, aina)).rows.find(row => row.kind === 'update_posted')!;
    expect(own.readAt).not.toBeNull();
    expect(outbox).toEqual([expect.objectContaining({ kind: 'update_posted', eventId, actorUserId: aina.id, actorName: 'Aina', body: 'We meet at the lobby at 6:45.' })]);
    expect([...outbox[0].to].sort()).toEqual([aina.id, fariq.id, mei.id].sort());
  });

  it('quotes only the start of a long one in the notification, and keeps all of it', async () => {
    const { aina, fariq, eventId } = await trio();
    const long = `${'Bring snacks to share. '.repeat(30)}THE END`;
    await postUpdate(t.db, aina, eventId, long, now);
    const line = (await listActivity(t.db, fariq)).rows.find(row => row.kind === 'update_posted')!;
    expect((line.details.note ?? '').endsWith('…')).toBe(true);
    expect(line.details.note).not.toContain('THE END');
    expect((await listUpdates(t.db, eventId))[0].body).toContain('THE END');
  });

  it('is for the organiser: a member is refused, and someone outside does not learn the event exists', async () => {
    const { fariq, eventId } = await trio();
    const stranger = await addUser(t.db, 'Sam');
    await expect(postUpdate(t.db, fariq, eventId, 'Hello', now)).rejects.toMatchObject({ kind: 'forbidden' });
    await expect(postUpdate(t.db, stranger, eventId, 'Hello', now)).rejects.toMatchObject({ kind: 'not_found' });
    expect(await listUpdates(t.db, eventId)).toEqual([]);
  });

  it('is refused for a cancelled event, and for words that are empty or too many', async () => {
    const { aina, eventId } = await trio();
    await expect(postUpdate(t.db, aina, eventId, ' \n ', now)).rejects.toMatchObject({ kind: 'validation', fields: { body: 'Write what you want to tell everyone.' } });
    await expect(postUpdate(t.db, aina, eventId, 'x'.repeat(UPDATE_MAX + 1), now)).rejects.toMatchObject({ kind: 'validation', fields: { body: 'Keep it to 1,000 characters or fewer.' } });
    // Exactly the most is fine, and a letter outside the usual alphabet counts as one.
    await postUpdate(t.db, aina, eventId, 'ä'.repeat(UPDATE_MAX), now);
    await cancelEvent(t.db, aina, eventId, now);
    await expect(postUpdate(t.db, aina, eventId, 'Too late', now)).rejects.toMatchObject({ kind: 'conflict', message: 'This event was cancelled.' });
    expect(await listUpdates(t.db, eventId)).toHaveLength(1);
  });

  it('takes a few a day, since each one is an email to everyone, and more once a day has passed', async () => {
    const { aina, eventId } = await trio();
    for (let i = 0; i < UPDATES_PER_DAY; i++) await postUpdate(t.db, aina, eventId, `Update ${i}`, new Date(now.getTime() + i * 1000));
    await expect(postUpdate(t.db, aina, eventId, 'One too many', new Date(now.getTime() + 60_000)))
      .rejects.toMatchObject({ kind: 'conflict', message: expect.stringContaining('5 updates in the last day') });
    await postUpdate(t.db, aina, eventId, 'Tomorrow', new Date(now.getTime() + 25 * 60 * 60 * 1000));
    expect(await listUpdates(t.db, eventId, 100)).toHaveLength(UPDATES_PER_DAY + 1);
  });

  it('counts the day per event', async () => {
    const aina = await addUser(t.db, 'Aina');
    const first = await eventWithMembers(t.db, aina, [], 'Steamboat Night');
    const second = await eventWithMembers(t.db, aina, [], 'Karaoke');
    for (let i = 0; i < UPDATES_PER_DAY; i++) await postUpdate(t.db, aina, first.eventId, `Update ${i}`, now);
    await postUpdate(t.db, aina, second.eventId, 'Fresh', now);
    expect(await listUpdates(t.db, second.eventId)).toHaveLength(1);
  });

  it('goes when its event is deleted', async () => {
    const { aina, eventId } = await trio();
    await postUpdate(t.db, aina, eventId, 'Hello', now);
    await t.db.delete(events).where(eq(events.id, eventId));
    expect(await t.db.select().from(eventUpdates).where(eq(eventUpdates.eventId, eventId))).toEqual([]);
  });
});

describe('who is emailed the update', () => {
  const deps = () => ({ db: t.db, mailer, baseUrl: 'https://kabooom.example' });

  it('everyone in the event but the one who wrote it, with their words', async () => {
    const { aina, fariq, mei, eventId } = await trio();
    const outbox: Notice[] = [];
    await postUpdate(t.db, aina, eventId, 'We meet at the lobby at 6:45.\nBring a jacket.', now, outbox);
    await deliverNotices(deps(), outbox);
    expect(sent.map(message => message.to).sort()).toEqual([fariq.email, mei.email].sort());
    const mail = sent.find(message => message.to === fariq.email)!;
    expect(mail.subject).toBe('Steamboat Night: an update from Aina');
    expect(mail.text).toContain('Aina posted an update on Steamboat Night.');
    expect(mail.text).toContain('We meet at the lobby at 6:45.');
    expect(mail.text).toContain('Bring a jacket.');
    expect(mail.text).toContain(`https://kabooom.example/events/${eventId}`);
  });

  it('not someone who muted the event, left it, or turned notice emails off', async () => {
    const { aina, fariq, mei, eventId } = await trio();
    const sam = await addUser(t.db, 'Sam');
    await t.db.insert(participants).values({ id: newId(), eventId, email: sam.email, userId: sam.id, role: 'guest', answer: 'going', sendStatus: 'sent' });
    await setMuted(t.db, fariq, eventId, true, now);
    await saveProfile(t.db, mei, { payDetails: '', qr: 'keep', autoReminders: true, notices: false });
    await leaveEvent(t.db, sam, eventId, now);
    const outbox: Notice[] = [];
    await postUpdate(t.db, aina, eventId, 'We meet at the lobby at 6:45.', now, outbox);
    await deliverNotices(deps(), outbox);
    expect(sent).toEqual([]);
    // The muted one still has the line, but not as new.
    expect(await countUnread(t.db, fariq.id)).toBe(0);
    expect((await listActivity(t.db, fariq)).rows.some(row => row.kind === 'update_posted')).toBe(true);
  });
});
