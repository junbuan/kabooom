import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { refusal } from './helpers/rules';
import type { Db } from '../../src/lib/db/client';
import { activity, billPeople, billShares, bills, emailLog } from '../../src/lib/db/schema';
import { memberKey } from '../../src/lib/bills/access';
import { getBillForUser } from '../../src/lib/bills/read';
import { closeBill, markIPaid } from '../../src/lib/bills/settle';
import { addGuest, approveMeal } from '../../src/lib/bills/write';
import { createCaptureMailer, readCaptured } from '../../src/lib/mail/capture';
import type { Mailer } from '../../src/lib/mail/mailer';
import { getProfile, saveProfile } from '../../src/lib/profiles';
import { nudgeMeal, remindEveryone, remindNow, sendDueReminders, type ReminderDeps } from '../../src/lib/reminders';
import type { SessionUser } from '../../src/lib/session';

/** Payment reminders (spec §6.4). Every test has a database of its own: the daily job looks at every bill. */

let t: TestDb;
let dir: string;
let deps: ReminderDeps;
beforeEach(async () => {
  t = await createTestDb();
  dir = await mkdtemp(join(tmpdir(), 'kabooom-reminders-'));
  deps = { db: t.db, mailer: createCaptureMailer(dir), baseUrl: 'http://localhost:4329' };
});
afterEach(async () => { await t.drop(); });

// 9 AM in Malaysia on Friday 20 November 2026, when the daily job runs.
const now = new Date('2026-11-20T01:00:00Z');
const plusDays = (at: Date, days: number) => new Date(at.getTime() + days * 24 * 60 * 60 * 1000);
const plusHours = (at: Date, hours: number) => new Date(at.getTime() + hours * 60 * 60 * 1000);

/** A bill split equally and closed `daysAgo` days before `now`: RM 60.00 between two people is RM 30.00 each. */
async function closedBill(payer: SessionUser, eventId: string, daysAgo: number, overrides: { total?: string; description?: string } = {}) {
  const billId = await billFor(t.db, payer, eventId, { total: '60.00', splitMode: 'equal', ...overrides });
  await closeBill(t.db, payer, billId);
  await t.db.update(bills).set({ closedAt: plusDays(now, -daysAgo) }).where(eq(bills.id, billId));
  return billId;
}
const sent = async () => readCaptured(dir);
/** Edit profile's Save with only automatic reminders changed. */
const setAutoReminders = (who: SessionUser, on: boolean) => saveProfile(t.db, who, { payDetails: '', qr: 'keep', autoReminders: on });
const autoRemindersOn = async (who: SessionUser) => (await getProfile(t.db, who.id)).autoReminders;

/** Aina paid RM 100.00, split equally five ways and closed four days ago: four people owe RM 20.00 each. */
async function fourOwing(): Promise<SessionUser[]> {
  const aina = await addUser(t.db, 'Aina');
  const owing = [await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei'), await addUser(t.db, 'Sam'), await addUser(t.db, 'Wei')];
  const { eventId } = await eventWithMembers(t.db, aina, owing);
  await closedBill(aina, eventId, 4, { total: '100.00' });
  return owing;
}

/** The database, except that writing the first Activity line fails the way a dropped connection does. */
function dropsFirstActivityLine(db: Db): Db {
  let dropped = false;
  return new Proxy(db, {
    get(target, prop, receiver) {
      if (prop !== 'insert') return Reflect.get(target, prop, receiver);
      return (table: Parameters<Db['insert']>[0]) => {
        if (table === activity && !dropped) {
          dropped = true;
          throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
        }
        return target.insert(table);
      };
    },
  });
}

describe('the daily reminders', () => {
  it('reminds people who still owe, three days after closing, then every three days, five times at most', async () => {
    const aina = await addUser(t.db, 'Aina');
    const fariq = await addUser(t.db, 'Fariq');
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    const billId = await closedBill(aina, eventId, 4);
    expect(await sendDueReminders(deps, now)).toEqual({ emails: 1, shares: 1 });
    expect(await sendDueReminders(deps, now)).toEqual({ emails: 0, shares: 0 });
    expect(await sendDueReminders(deps, plusDays(now, 2))).toEqual({ emails: 0, shares: 0 });
    for (let i = 1; i <= 4; i++) expect((await sendDueReminders(deps, plusDays(now, 3 * i))).shares).toBe(1);
    expect((await sendDueReminders(deps, plusDays(now, 15))).shares).toBe(0);

    const mail = (await sent()).at(-1)!;
    expect(mail.to).toBe(fariq.email);
    expect(mail.subject).toBe('Reminder: you owe RM 30.00 on Kabooom');
    expect(mail.text).toContain('RM 30.00 to Aina for Haidilao SS15 (Steamboat Night)');
    expect(mail.text).toContain(`http://localhost:4329/events/${eventId}/bills/${billId}`);
    expect(mail.text).toContain('Turn these reminders off on your Account page: http://localhost:4329/account');
    const log = await t.db.select().from(emailLog).where(eq(emailLog.kind, 'reminder'));
    expect(log.map(row => [row.toEmail, row.status])).toEqual(Array(5).fill([fariq.email, 'sent']));
  });

  it("skips shares said to be paid, the payer's own share, people not on Kabooom, bills closed under 3 days ago, and anyone who turned reminders off", async () => {
    const [aina, fariq, mei, sam] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei'), await addUser(t.db, 'Sam')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei, sam]);
    const billId = await billFor(t.db, aina, eventId, { total: '100.00', splitMode: 'equal' });
    await addGuest(t.db, aina, billId, 'Uncle Lim', '10');
    const guest = (await getBillForUser(t.db, aina, billId)).people.find(p => p.name === 'Uncle Lim')!;
    await approveMeal(t.db, aina, billId, guest.key, 1000);
    await closeBill(t.db, aina, billId);
    await t.db.update(bills).set({ closedAt: plusDays(now, -4) }).where(eq(bills.id, billId));
    await markIPaid(t.db, fariq, billId);
    await setAutoReminders(mei, false);
    expect(await autoRemindersOn(mei)).toBe(false);
    expect(await autoRemindersOn(sam)).toBe(true);
    // Sam also owes on a bill closed two days ago: not yet.
    await closedBill(aina, eventId, 2, { description: 'Bubble tea' });

    expect(await sendDueReminders(deps, now)).toEqual({ emails: 1, shares: 1 });
    const [mail] = await sent();
    expect(mail.to).toBe(sam.email);
    expect(mail.subject).toBe('Reminder: you owe RM 20.00 on Kabooom');
    expect(mail.text).not.toContain('Bubble tea');
  });

  it('sends one email per person for everything they owe, with how to pay', async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    await saveProfile(t.db, aina, { payDetails: 'Maybank 1234', qr: 'keep', autoReminders: true });
    const steamboat = await eventWithMembers(t.db, aina, [fariq]);
    const karaoke = await eventWithMembers(t.db, mei, [fariq], 'Karaoke');
    await closedBill(aina, steamboat.eventId, 4);
    await closedBill(mei, karaoke.eventId, 5, { total: '20.00', description: 'Bubble tea' });

    expect(await sendDueReminders(deps, now)).toEqual({ emails: 1, shares: 2 });
    const [mail] = await sent();
    expect(mail.subject).toBe('Reminder: you owe RM 40.00 on Kabooom');
    expect(mail.text).toContain('RM 30.00 to Aina for Haidilao SS15 (Steamboat Night)');
    expect(mail.text).toContain('How to pay Aina: Maybank 1234');
    expect(mail.text).toContain('RM 10.00 to Mei for Bubble tea (Karaoke)');
    expect(mail.text).not.toContain('How to pay Mei');
  });

  it("doesn't count a reminder that couldn't be sent, and tries again at the next due date", async () => {
    const aina = await addUser(t.db, 'Aina');
    const fariq = await addUser(t.db, 'Fariq');
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    await closedBill(aina, eventId, 4);
    const failing = { kind: 'capture' as const, send: async () => { throw new Error('smtp down'); } };
    expect(await sendDueReminders({ ...deps, mailer: failing }, now)).toEqual({ emails: 0, shares: 0 });
    // Like any reminder, it waits three days...
    expect(await sendDueReminders(deps, now)).toEqual({ emails: 0, shares: 0 });
    // ...and the failed one doesn't use up any of the five.
    for (let i = 1; i <= 5; i++) expect((await sendDueReminders(deps, plusDays(now, 3 * i))).shares).toBe(1);
    expect((await sendDueReminders(deps, plusDays(now, 18))).shares).toBe(0);
    expect(await sent()).toHaveLength(5);
  });

  it('never reminds twice when the job runs twice at once', async () => {
    const aina = await addUser(t.db, 'Aina');
    const fariq = await addUser(t.db, 'Fariq');
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    await closedBill(aina, eventId, 4);
    const [a, b] = await Promise.all([sendDueReminders(deps, now), sendDueReminders(deps, now)]);
    expect(a.shares + b.shares).toBe(1);
    expect(await sent()).toHaveLength(1);
  });

  it('never reminds twice when two runs are made to wait on the same share', async () => {
    const aina = await addUser(t.db, 'Aina');
    const fariq = await addUser(t.db, 'Fariq');
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    await closedBill(aina, eventId, 4);
    const [{ id: shareId }] = await t.db.select({ id: billShares.billPersonId }).from(billShares).where(eq(billShares.paymentStatus, 'owed'));
    // A third transaction holds the share's row, so both runs queue up behind it before either can claim it.
    const holder = await t.pool.connect();
    try {
      await holder.query('begin');
      await holder.query('select 1 from bill_shares where bill_person_id = $1 for update', [shareId]);
      const runs = Promise.all([sendDueReminders(deps, now), sendDueReminders(deps, now)]);
      let waiting = 0;
      for (let i = 0; i < 100 && waiting < 2; i++) {
        await new Promise(resolve => setTimeout(resolve, 50));
        const { rows } = await t.pool.query(`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`);
        waiting = rows[0].n;
      }
      expect(waiting).toBe(2);
      await holder.query('commit');
      const [a, b] = await runs;
      expect(a.shares + b.shares).toBe(1);
      expect(await sent()).toHaveLength(1);
    } finally {
      holder.release();
    }
  });

  it('reminds everyone else when a run cut short by a dropped connection is tried again', async () => {
    const owing = await fourOwing();
    // The first email goes out, then the connection drops while its Activity line is being written.
    await expect(sendDueReminders({ ...deps, db: dropsFirstActivityLine(t.db) }, now)).rejects.toThrow('ECONNRESET');
    // The daily job's endpoint tries once more after a dropped connection (src/pages/api/cron/reminders.ts).
    await sendDueReminders(deps, now);
    expect((await sent()).map(mail => mail.to).sort()).toEqual(owing.map(person => person.email).sort());
    const shares = await t.db.select({ autoReminders: billShares.autoReminders }).from(billShares).where(eq(billShares.paymentStatus, 'owed'));
    expect(shares.map(share => share.autoReminders)).toEqual([1, 1, 1, 1]);
  });

  it("leaves everyone a stopped run hadn't reached due for the next one", async () => {
    await fourOwing();
    let sends = 0;
    let inFlight = '';
    let stop!: () => void;
    const stopped = new Promise<void>(resolve => { stop = resolve; });
    // The first email goes out. The run is stopped while the second is on its way, as when the function runs out of
    // time waiting on a slow mail server: nothing after that point runs.
    const stalls: Mailer = {
      kind: 'capture',
      async send(message) {
        sends += 1;
        if (sends === 1) return deps.mailer.send(message);
        inFlight = message.to;
        stop();
        return new Promise<never>(() => {});
      },
    };
    void sendDueReminders({ ...deps, mailer: stalls }, now);
    await stopped;

    // The next day's run reminds the two people it never got to. The one whose email was on its way may have it,
    // so they wait for their next due date like anyone reminded.
    expect(await sendDueReminders(deps, plusDays(now, 1))).toEqual({ emails: 2, shares: 2 });
    const to = (await sent()).map(mail => mail.to);
    expect(to).toHaveLength(3);
    expect(new Set(to).size).toBe(3);
    expect(to).not.toContain(inFlight);
  });
});

describe('Remind', () => {
  it('lets the payer remind someone now, once a day, without using up the automatic ones', async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const billId = await closedBill(aina, eventId, 1, { total: '90.00' });
    // Turning automatic reminders off doesn't stop a friend's Remind.
    await setAutoReminders(fariq, false);
    await remindNow(deps, aina, billId, memberKey(pid(fariq)), now);
    const [mail] = await sent();
    expect(mail.to).toBe(fariq.email);
    expect(mail.subject).toBe('Reminder: you owe RM 30.00 on Kabooom');
    expect(mail.text).toContain('Aina sent you a reminder.');
    expect(mail.text).toContain('RM 30.00 to Aina for Haidilao SS15 (Steamboat Night)');
    expect(mail.text).not.toContain('Turn these reminders off');

    expect((await refusal(remindNow(deps, aina, billId, memberKey(pid(fariq)), plusHours(now, 5)))).message)
      .toBe('Reminded today. You can remind again tomorrow.');
    expect((await refusal(remindNow(deps, fariq, billId, memberKey(pid(mei)), now))).kind).toBe('forbidden');
    expect((await refusal(remindNow(deps, aina, billId, memberKey(pid(aina)), now))).kind).toBe('conflict');
    await remindNow(deps, aina, billId, memberKey(pid(fariq)), plusHours(now, 24));
    expect(await sent()).toHaveLength(2);
    const [share] = await t.db.select({ autoReminders: billShares.autoReminders }).from(billShares)
      .innerJoin(billPeople, eq(billPeople.id, billShares.billPersonId)).where(eq(billPeople.participantId, pid(fariq)));
    expect(share.autoReminders).toBe(0);
    // A Remind counts as the last reminder: Mei, never reminded, is due; Fariq waits.
    await setAutoReminders(fariq, true);
    expect(await sendDueReminders(deps, plusDays(now, 3))).toEqual({ emails: 1, shares: 1 });
    expect((await sent()).at(-1)!.to).toBe(mei.email);
  });

  it("doesn't keep the bill waiting while the reminder email is on its way", async () => {
    const aina = await addUser(t.db, 'Aina');
    const fariq = await addUser(t.db, 'Fariq');
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq]);
    const billId = await closedBill(aina, eventId, 1);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const slow = { kind: 'capture' as const, send: async () => { await gate; } };
    const reminding = remindNow({ ...deps, mailer: slow }, aina, billId, memberKey(pid(fariq)), now);
    // While the email is still being sent, Fariq says they've paid: that mustn't wait for the email.
    const paid = markIPaid(t.db, fariq, billId).then(() => 'paid');
    const first = await Promise.race([paid, new Promise(resolve => setTimeout(() => resolve('still waiting'), 1500))]);
    release();
    await reminding;
    await paid;
    expect(first).toBe('paid');
  });

  it("gives the day's Remind back when the email couldn't be sent", async () => {
    const aina = await addUser(t.db, 'Aina');
    const fariq = await addUser(t.db, 'Fariq');
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq]);
    const billId = await closedBill(aina, eventId, 1);
    const failing = { kind: 'capture' as const, send: async () => { throw new Error('smtp down'); } };
    await expect(remindNow({ ...deps, mailer: failing }, aina, billId, memberKey(pid(fariq)), now)).rejects.toThrow();
    await remindNow(deps, aina, billId, memberKey(pid(fariq)), plusHours(now, 1));
    expect(await sent()).toHaveLength(1);
    const log = await t.db.select().from(emailLog).where(eq(emailLog.kind, 'reminder'));
    expect(log.map(row => row.status)).toEqual(['failed', 'sent']);
  });

  it('only reminds people on Kabooom, on a closed bill', async () => {
    const aina = await addUser(t.db, 'Aina');
    const fariq = await addUser(t.db, 'Fariq');
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq]);
    const open = await billFor(t.db, aina, eventId, { total: '60.00', splitMode: 'equal' });
    expect((await refusal(remindNow(deps, aina, open, memberKey(pid(fariq)), now))).message).toBe('This bill is still open.');
    await addGuest(t.db, aina, open, 'Uncle Lim', '10');
    const guest = (await getBillForUser(t.db, aina, open)).people.find(p => p.name === 'Uncle Lim')!;
    await approveMeal(t.db, aina, open, guest.key, 1000);
    await closeBill(t.db, aina, open);
    expect((await refusal(remindNow(deps, aina, open, guest.key, now))).message)
      .toBe('Only people on Kabooom can be reminded.');
    expect(await sent()).toHaveLength(0);
  });
});

// Review suggestion 4: a payer chasing a whole table had to press Remind once for each person.
describe('Remind everyone unpaid', () => {
  it('reminds each member who still owes, once, and says how many it reached', async () => {
    const aina = await addUser(t.db, 'Aina');
    const [fariq, mei, sam] = [await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei'), await addUser(t.db, 'Sam')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei, sam]);
    const billId = await closedBill(aina, eventId, 0, { total: '80.00' });
    await markIPaid(t.db, sam, billId);
    expect(await remindEveryone(deps, aina, billId, now)).toEqual({ reminded: 2, already: 0, failed: 0 });
    // Fariq and Mei: Sam says he has paid, so he isn't chased; Aina paid, so she isn't either.
    expect((await sent()).map(mail => mail.to).sort()).toEqual([fariq.email, mei.email].sort());
    expect((await sent())[0].text).toContain('Aina sent you a reminder.');
    // Again the same day: everyone has been reminded.
    expect(await remindEveryone(deps, aina, billId, plusHours(now, 3))).toEqual({ reminded: 0, already: 2, failed: 0 });
    expect(await sent()).toHaveLength(2);
    // The next day they can be reminded again.
    expect(await remindEveryone(deps, aina, billId, plusDays(now, 1))).toEqual({ reminded: 2, already: 0, failed: 0 });
  });

  it('leaves out people not on Kabooom, the payer, and the organiser who asked', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    // Fariq paid. Aina, the organiser, and Uncle Tan, who isn't on Kabooom, owe him; Aina asks to remind everyone.
    const billId = await billFor(t.db, fariq, eventId, { total: '60.00' });
    const { enterMeal } = await import('../../src/lib/bills/write');
    await enterMeal(t.db, fariq, billId, '20.00');
    await enterMeal(t.db, aina, billId, '20.00');
    await addGuest(t.db, fariq, billId, 'Uncle Tan', '20.00');
    const tan = (await getBillForUser(t.db, fariq, billId)).people.find(person => person.name === 'Uncle Tan')!;
    await approveMeal(t.db, fariq, billId, tan.key, 2000);
    await closeBill(t.db, fariq, billId);
    expect(await remindEveryone(deps, aina, billId, now)).toEqual({ reminded: 0, already: 0, failed: 0 });
    expect(await sent()).toHaveLength(0);
    // Fariq, the payer, asking, does reach Aina.
    expect(await remindEveryone(deps, fariq, billId, now)).toEqual({ reminded: 1, already: 0, failed: 0 });
    expect((await sent()).map(mail => mail.to)).toEqual([aina.email]);
  });

  it('is for the payer and the organiser, on a closed bill', async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const billId = await closedBill(aina, eventId, 0, { total: '90.00' });
    expect((await refusal(remindEveryone(deps, fariq, billId, now))).kind).toBe('forbidden');
    const open = await billFor(t.db, aina, eventId);
    expect((await refusal(remindEveryone(deps, aina, open, now))).message).toBe('This bill is still open.');
    expect(await sent()).toHaveLength(0);
  });

  it('counts someone it could not email as failed, and goes on to the rest', async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const billId = await closedBill(aina, eventId, 0, { total: '90.00' });
    const capture = createCaptureMailer(dir);
    const flaky: Mailer = { kind: 'capture', send: message => (message.to === fariq.email ? Promise.reject(new Error('smtp down')) : capture.send(message)) };
    expect(await remindEveryone({ ...deps, mailer: flaky }, aina, billId, now)).toEqual({ reminded: 1, already: 0, failed: 1 });
    expect((await sent()).map(mail => mail.to)).toEqual([mei.email]);
    // Fariq's reminder was taken back, so a second try reaches him.
    expect(await remindEveryone(deps, aina, billId, plusHours(now, 1))).toEqual({ reminded: 1, already: 1, failed: 0 });
  });
});

describe('Nudge: asking for a meal', () => {
  /** Aina pays an open bill split by meal; Fariq and Mei have entered nothing. */
  async function openBillWith(...names: string[]) {
    const aina = await addUser(t.db, 'Aina');
    const people = await Promise.all(names.map(name => addUser(t.db, name)));
    const { eventId, pid } = await eventWithMembers(t.db, aina, people);
    const billId = await billFor(t.db, aina, eventId, { description: 'Haidilao SS15' });
    return { aina, people, eventId, billId, pid };
  }

  it('emails someone who has not entered a meal, with a link to the bill', async () => {
    const { aina, people: [fariq], eventId, billId, pid } = await openBillWith('Fariq', 'Mei');
    await nudgeMeal(deps, aina, billId, pid(fariq), now);
    const [mail] = await sent();
    expect(mail.to).toBe(fariq.email);
    expect(mail.subject).toBe('Aina is waiting for your meal on Haidilao SS15');
    expect(mail.text).toContain(`http://localhost:4329/events/${eventId}/bills/${billId}`);
    // A friend asked for it: it doesn't say how to turn emails off, because they can't turn this one off.
    expect(mail.text).not.toContain('Turn these emails off');
    expect(await t.db.select().from(emailLog).where(eq(emailLog.billId, billId))).toEqual([
      expect.objectContaining({ kind: 'nudge', toEmail: fariq.email, sentBy: aina.id, status: 'sent' }),
    ]);
  });

  it('goes to someone who turned the automatic emails off, and allows one a day for each person and bill', async () => {
    const { aina, people: [fariq, mei], eventId, billId, pid } = await openBillWith('Fariq', 'Mei');
    await saveProfile(t.db, fariq, { payDetails: '', qr: 'keep', autoReminders: false, notices: false });
    await nudgeMeal(deps, aina, billId, pid(fariq), now);
    expect((await refusal(nudgeMeal(deps, aina, billId, pid(fariq), plusHours(now, 2)))).message).toBe('Nudged today. You can nudge again tomorrow.');
    // Someone else is a different nudge, and so is another bill.
    await nudgeMeal(deps, aina, billId, pid(mei), plusHours(now, 2));
    const other = await billFor(t.db, aina, eventId, { description: 'Karaoke' });
    await nudgeMeal(deps, aina, other, pid(fariq), plusHours(now, 2));
    expect(await sent()).toHaveLength(3);
    // Tomorrow, the same person and bill can be nudged again.
    await nudgeMeal(deps, aina, billId, pid(fariq), plusDays(now, 1));
    expect(await sent()).toHaveLength(4);
  });

  it('is sent once when it is tapped twice at once, and a nudge that failed can be tried again', async () => {
    const { aina, people: [fariq], billId, pid } = await openBillWith('Fariq');
    const results = await Promise.allSettled([nudgeMeal(deps, aina, billId, pid(fariq), now), nudgeMeal(deps, aina, billId, pid(fariq), now)]);
    expect(results.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await sent()).toHaveLength(1);

    const second = await openBillWith('Mei');
    const down: Mailer = { kind: 'capture', send: () => Promise.reject(new Error('smtp down')) };
    await expect(nudgeMeal({ ...deps, mailer: down }, second.aina, second.billId, second.pid(second.people[0]), now)).rejects.toThrow('The nudge could not be sent.');
    expect(await t.db.select().from(emailLog).where(eq(emailLog.billId, second.billId))).toEqual([expect.objectContaining({ status: 'failed', error: 'smtp down' })]);
    await nudgeMeal(deps, second.aina, second.billId, second.pid(second.people[0]), now);
    expect((await sent()).filter(mail => mail.to === second.people[0].email)).toHaveLength(1);
  });

  it('is only for someone with a meal still to enter, on an open bill split by meal', async () => {
    const { aina, people: [fariq, mei, sam], eventId, billId, pid } = await openBillWith('Fariq', 'Mei', 'Sam');
    const { enterMeal, markNotOnBill } = await import('../../src/lib/bills/write');
    await enterMeal(t.db, fariq, billId, '20.00');
    await markNotOnBill(t.db, aina, billId, memberKey(pid(mei)));
    const said = async (work: Promise<unknown>) => (await refusal(work)).message;
    expect(await said(nudgeMeal(deps, aina, billId, pid(fariq), now))).toBe("Fariq isn't one to nudge on this bill.");
    expect(await said(nudgeMeal(deps, aina, billId, pid(mei), now))).toBe("Mei isn't one to nudge on this bill.");
    expect(await said(nudgeMeal(deps, aina, billId, pid(aina), now))).toBe("That's you.");
    const equal = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '30' });
    expect(await said(nudgeMeal(deps, aina, equal, pid(sam), now))).toBe('This bill is split equally, so there are no meals to enter.');
    await closeBill(t.db, aina, equal);
    expect(await said(nudgeMeal(deps, aina, equal, pid(sam), now))).toBe('This bill is closed.');
    expect(await sent()).toHaveLength(0);
  });

  it('is the payer\'s and the organiser\'s to send, and nobody outside the event can name anyone in it', async () => {
    const { aina, people: [fariq, mei], billId, pid } = await openBillWith('Fariq', 'Mei');
    const sam = await addUser(t.db, 'Sam');
    expect((await refusal(nudgeMeal(deps, fariq, billId, pid(mei), now))).kind).toBe('forbidden');
    expect((await refusal(nudgeMeal(deps, sam, billId, pid(mei), now))).kind).toBe('not_found');
    expect((await refusal(nudgeMeal(deps, aina, billId, 'not-a-person', now))).kind).toBe('not_found');
    expect(await sent()).toHaveLength(0);
  });
});
