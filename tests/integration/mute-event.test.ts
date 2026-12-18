import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers, participantOf } from './helpers/people';
import { countUnread, listActivity, QUIET_WHEN_MUTED, recordActivity, type ActivityKind } from '../../src/lib/activity';
import { closeBill } from '../../src/lib/bills/settle';
import { sendEventReminders } from '../../src/lib/event-reminders';
import { getEventForUser, setMuted, updateEvent } from '../../src/lib/events';
import { leaveEvent } from '../../src/lib/membership';
import { createCaptureMailer, readCaptured } from '../../src/lib/mail/capture';
import type { Mailer, MailMessage } from '../../src/lib/mail/mailer';
import { deliverNotices, QUIET_NOTICES, type Notice } from '../../src/lib/notify';
import { newId } from '../../src/lib/ids';
import { participants } from '../../src/lib/db/schema';

/**
 * Mute this event: one member stops the emails and new-notification dots about it, and only that member. What they owe,
 * a cancellation and a new organiser still reach them; a notification is still listed, just not counted as new.
 */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const now = new Date('2027-01-29T01:00:00Z');
const sent: MailMessage[] = [];
const mailer: Mailer = { kind: 'capture', async send(message) { sent.push(message); } };
const deps = () => ({ db: t.db, mailer, baseUrl: 'https://kabooom.example' });
beforeEach(() => { sent.length = 0; });

async function trio(db = t.db) {
  const [aina, fariq, mei] = [await addUser(db, 'Aina'), await addUser(db, 'Fariq'), await addUser(db, 'Mei')];
  const { eventId, pid } = await eventWithMembers(db, aina, [fariq, mei]);
  return { aina, fariq, mei, eventId, pid };
}

describe('muting and unmuting', () => {
  it('a member mutes and unmutes it for themselves alone', async () => {
    const { aina, fariq, mei, eventId } = await trio();
    expect((await getEventForUser(t.db, fariq, eventId)).you.muted).toBe(false);
    expect(await setMuted(t.db, fariq, eventId, true, now)).toEqual({ muted: true });
    expect((await getEventForUser(t.db, fariq, eventId)).you.muted).toBe(true);
    // Nobody else's view of it changes.
    expect((await getEventForUser(t.db, mei, eventId)).you.muted).toBe(false);
    expect((await getEventForUser(t.db, aina, eventId)).you.muted).toBe(false);
    expect(await setMuted(t.db, fariq, eventId, false, now)).toEqual({ muted: false });
    expect((await getEventForUser(t.db, fariq, eventId)).you.muted).toBe(false);
  });

  it('muting twice, or unmuting what is not muted, changes nothing, and the first time is kept', async () => {
    const { fariq, eventId } = await trio();
    await setMuted(t.db, fariq, eventId, false, now);
    expect((await participantOf(t.db, eventId, fariq)).mutedAt).toBeNull();
    await setMuted(t.db, fariq, eventId, true, now);
    await setMuted(t.db, fariq, eventId, true, new Date(now.getTime() + 60_000));
    expect((await participantOf(t.db, eventId, fariq)).mutedAt).toEqual(now);
  });

  it('the organiser can mute their own event', async () => {
    const { aina, eventId } = await trio();
    await setMuted(t.db, aina, eventId, true, now);
    expect((await getEventForUser(t.db, aina, eventId)).you.muted).toBe(true);
  });

  it('is for members: not someone outside it, only invited, or who has left', async () => {
    const { aina, fariq, eventId } = await trio();
    const stranger = await addUser(t.db, 'Sam');
    await expect(setMuted(t.db, stranger, eventId, true, now)).rejects.toMatchObject({ kind: 'not_found' });
    const invited = await addUser(t.db, 'Wei');
    await t.db.insert(participants).values({ id: newId(), eventId, email: invited.email, userId: invited.id, role: 'guest', answer: 'invited', sendStatus: 'sent' });
    await expect(setMuted(t.db, invited, eventId, true, now)).rejects.toMatchObject({ kind: 'not_found' });
    await leaveEvent(t.db, fariq, eventId, now);
    await expect(setMuted(t.db, fariq, eventId, true, now)).rejects.toMatchObject({ kind: 'not_found' });
    // And a muted event's organiser is untouched by any of it.
    expect((await getEventForUser(t.db, aina, eventId)).you.muted).toBe(false);
  });
});

describe('what a muted event shows in Notifications', () => {
  it("lists its chatter but doesn't count it as new, for the one who muted it only", async () => {
    const { aina, fariq, mei, eventId } = await trio();
    await setMuted(t.db, fariq, eventId, true, now);
    await updateEvent(t.db, aina, eventId, { title: 'Steamboat Night', startDate: '2027-01-30', startTime: '19:00', place: 'Sunway Pyramid' }, now);
    // Fariq has the line, already read; Mei has it as new.
    const fariqs = (await listActivity(t.db, fariq)).rows;
    expect(fariqs.map(row => row.kind)).toContain('event_edited');
    expect(fariqs.find(row => row.kind === 'event_edited')!.readAt).not.toBeNull();
    expect(await countUnread(t.db, fariq.id)).toBe(0);
    expect(await countUnread(t.db, mei.id)).toBeGreaterThan(0);
    expect((await listActivity(t.db, mei)).rows.find(row => row.kind === 'event_edited')!.readAt).toBeNull();
  });

  it('still counts money as new: a bill closed, with what they owe', async () => {
    const { aina, fariq, mei, eventId } = await trio();
    await setMuted(t.db, fariq, eventId, true, now);
    const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '30', description: 'Boba' });
    await closeBill(t.db, aina, billId, []);
    const fariqs = (await listActivity(t.db, fariq)).rows;
    expect(fariqs.find(row => row.kind === 'bill_closed')!.readAt).toBeNull();
    // Of everything the bill wrote for Fariq, only the closing is new.
    expect(fariqs.filter(row => row.readAt === null).map(row => row.kind)).toEqual(['bill_closed']);
    expect(await countUnread(t.db, fariq.id)).toBe(1);
    expect(await countUnread(t.db, mei.id)).toBeGreaterThanOrEqual(1);
  });

  it("only mutes the event it is set on", async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const first = await eventWithMembers(t.db, aina, [fariq], 'Steamboat Night');
    const second = await eventWithMembers(t.db, aina, [fariq], 'Karaoke');
    await setMuted(t.db, fariq, first.eventId, true, now);
    for (const { eventId } of [first, second]) {
      await recordActivity(t.db, { kind: 'event_edited', eventId, actorUserId: aina.id, details: { actorName: 'Aina', eventTitle: 'x' }, to: [aina.id, fariq.id] }, now);
    }
    const rows = (await listActivity(t.db, fariq)).rows;
    expect(rows.find(row => row.eventId === first.eventId)!.readAt).not.toBeNull();
    expect(rows.find(row => row.eventId === second.eventId)!.readAt).toBeNull();
  });

  it('counts a kind nobody has called chatter as new, so a new kind is never silenced by mistake', () => {
    const loud: ActivityKind[] = [
      'event_cancelled', 'organiser_changed', 'removed_from_event', 'auto_removed', 'meal_sent_back', 'bill_closed',
      'said_paid', 'payment_confirmed', 'marked_paid', 'not_yet', 'payment_undone', 'reminded', 'auto_reminder',
    ];
    for (const kind of loud) expect(QUIET_WHEN_MUTED.has(kind), kind).toBe(false);
  });
});

describe('what a muted event stops emailing', () => {
  async function base() {
    const { aina, fariq, mei, eventId } = await trio();
    await setMuted(t.db, fariq, eventId, true, now);
    return {
      fariq, mei,
      common: { eventId, actorUserId: aina.id, actorName: 'Aina', eventTitle: 'Steamboat Night', to: [fariq.id, mei.id] },
      aina,
    };
  }

  it.each([
    ['date_picked', { when: 'Sat, 6 Mar 2027' }],
    ['event_changed', { changes: [{ field: 'place', from: 'Haidilao SS15', to: 'Sunway Pyramid' }] }],
  ] as const)('a %s notice goes to the one who has not muted it', async (kind, extra) => {
    const { mei, common } = await base();
    await deliverNotices(deps(), [{ ...common, kind, ...extra } as Notice]);
    expect(sent.map(message => message.to)).toEqual([mei.email]);
  });

  it.each([
    ['event_cancelled', {}],
    ['organiser_changed', {}],
    ['bill_closed', { billId: 'b1', billDescription: 'Boba', payerName: 'Aina', payerUserId: 'x', amounts: {} }],
    ['meal_sent_back', { billId: 'b1', billDescription: 'Boba', note: null }],
  ] as const)('a %s notice still goes to them', async (kind, extra) => {
    const { fariq, mei, common } = await base();
    await deliverNotices(deps(), [{ ...common, kind, ...extra } as Notice]);
    expect(sent.map(message => message.to).sort()).toEqual([fariq.email, mei.email].sort());
  });

  it('a said-paid notice goes to the payer even when they muted the event', async () => {
    const { fariq, common } = await base();
    await deliverNotices(deps(), [{ ...common, to: [fariq.id], actorName: 'Mei', kind: 'said_paid', billId: 'b1', billDescription: 'Boba', amountSen: 1000 } as Notice]);
    expect(sent.map(message => message.to)).toEqual([fariq.email]);
  });

  it('lists which notices are news, so a new one is sent until someone decides it is not', () => {
    expect([...QUIET_NOTICES].sort()).toEqual(['date_picked', 'event_changed', 'update_posted']);
  });
});

describe('the day-before email', () => {
  // The daily job looks at every event that starts tomorrow, so these have a database of their own.
  let own: TestDb;
  let dir: string;
  beforeEach(async () => { own = await createTestDb(); dir = await mkdtemp(join(tmpdir(), 'kabooom-mute-')); });
  afterEach(async () => { await own.drop(); });

  it("isn't sent to someone who muted the event, who is still named among those going", async () => {
    const { aina, fariq, mei, eventId } = await trio(own.db);
    await setMuted(own.db, fariq, eventId, true, now);
    const result = await sendEventReminders({ db: own.db, mailer: createCaptureMailer(dir), baseUrl: 'http://localhost:4329' }, now);
    expect(result).toEqual({ emails: 2, events: 1 });
    const mails = await readCaptured(dir);
    expect(mails.map(mail => mail.to).sort()).toEqual([aina.email, mei.email].sort());
    expect(mails[0].text).toContain('Going (3): Aina, Fariq, Mei');
  });
});
