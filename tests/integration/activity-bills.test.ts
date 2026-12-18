import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { refusal } from './helpers/rules';
import { listActivity, type ActivityKind } from '../../src/lib/activity';
import { memberKey } from '../../src/lib/bills/access';
import { getBillForUser } from '../../src/lib/bills/read';
import { closeBill, confirmPaid, markIPaid, markPaid, notYet, undoPaid } from '../../src/lib/bills/settle';
import { addGuest, approveMeal, enterMeal, enterMealFor, markNotOnBill, putBack, sendBack } from '../../src/lib/bills/write';
import { bills } from '../../src/lib/db/schema';
import { createCaptureMailer } from '../../src/lib/mail/capture';
import { remindNow, sendDueReminders } from '../../src/lib/reminders';
import type { SessionUser } from '../../src/lib/session';

/** Bill and payment activity (spec §6.6). Each test has a database of its own: the daily job looks at every bill. */

let t: TestDb;
beforeEach(async () => { t = await createTestDb(); });
afterEach(async () => { await t.drop(); });

const now = new Date('2026-11-20T01:00:00Z');
/** The kinds about bills and payments (the rest are about events). */
const BILL_KINDS = [
  'bill_added', 'bill_edited', 'bill_deleted', 'meal_entered', 'meal_entered_for', 'meal_approved', 'meal_sent_back',
  'guest_added', 'removed_from_bill', 'put_back', 'bill_closed', 'bill_reopened', 'said_paid', 'payment_confirmed',
  'marked_paid', 'not_yet', 'payment_undone', 'reminded', 'auto_reminder',
] as const satisfies readonly ActivityKind[];

/** A person's bill and payment lines, newest first. */
const billLines = async (who: SessionUser) =>
  (await listActivity(t.db, who)).rows.filter(row => (BILL_KINDS as readonly ActivityKind[]).includes(row.kind));
const kinds = async (who: SessionUser) => (await billLines(who)).map(row => row.kind);
const people = async () => ({
  aina: await addUser(t.db, 'Aina'), fariq: await addUser(t.db, 'Fariq'), mei: await addUser(t.db, 'Mei'), junHao: await addUser(t.db, 'Jun Hao'),
});
const mailDeps = async (send?: () => Promise<void>) => {
  const capture = createCaptureMailer(await mkdtemp(join(tmpdir(), 'kabooom-activity-bills-')));
  return { db: t.db, mailer: send ? { kind: 'capture' as const, send } : capture, baseUrl: 'http://localhost:4329' };
};

describe('bill activity', () => {
  it('records the life of a bill, from adding to paid', async () => {
    const { aina, fariq, mei, junHao } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei, junHao]);
    const billId = await billFor(t.db, fariq, eventId);
    await enterMeal(t.db, mei, billId, '40');
    await sendBack(t.db, aina, billId, memberKey(pid(mei)), 4000, 'You had the drink too');
    await enterMeal(t.db, mei, billId, '40');
    await approveMeal(t.db, aina, billId, memberKey(pid(mei)), 4000);
    await enterMealFor(t.db, fariq, billId, pid(junHao), '50');
    await enterMeal(t.db, fariq, billId, '60');
    await enterMeal(t.db, aina, billId, '55');
    await addGuest(t.db, aina, billId, 'Uncle Lim', '30');
    const guest = (await getBillForUser(t.db, aina, billId)).people.find(p => p.name === 'Uncle Lim')!;
    await markNotOnBill(t.db, aina, billId, guest.key);
    await putBack(t.db, aina, billId, guest.key);
    await approveMeal(t.db, aina, billId, guest.key, 3000);
    await closeBill(t.db, aina, billId);
    await markIPaid(t.db, mei, billId);
    await confirmPaid(t.db, fariq, billId, memberKey(pid(mei)));

    expect(await kinds(mei)).toEqual(['payment_confirmed', 'said_paid', 'bill_closed', 'meal_approved', 'meal_entered', 'meal_sent_back', 'meal_entered']);
    expect(await kinds(fariq)).toEqual(['payment_confirmed', 'said_paid', 'bill_closed', 'meal_entered', 'meal_entered_for', 'bill_added']);
    expect(await kinds(junHao)).toEqual(['bill_closed', 'meal_entered_for']);
    expect(await kinds(aina)).toEqual([
      'bill_closed', 'meal_approved', 'put_back', 'removed_from_bill', 'guest_added', 'meal_entered', 'meal_approved', 'meal_sent_back', 'bill_added',
    ]);

    const view = await getBillForUser(t.db, mei, billId);
    const meiShare = view.people.find(p => p.name === 'Mei')!.share!.amountSen;
    const fariqShare = view.people.find(p => p.name === 'Fariq')!.share!.amountSen;
    const meis = await billLines(mei);
    expect(meis.find(row => row.kind === 'meal_approved')!.details)
      .toMatchObject({ amountSen: 4000, subjectUserId: mei.id, subjectName: 'Mei', actorName: 'Aina', billDescription: 'Haidilao SS15', eventTitle: 'Steamboat Night' });
    expect(meis.find(row => row.kind === 'meal_sent_back')!.details).toMatchObject({ note: 'You had the drink too', amountSen: 4000 });
    expect(meis.find(row => row.kind === 'bill_closed')!.details).toMatchObject({ yourShareSen: meiShare, owingCount: 4, owingSen: 27550 - fariqShare });
    expect((await billLines(fariq)).find(row => row.kind === 'bill_closed')!.details.yourShareSen).toBeUndefined();
    expect((await billLines(fariq)).find(row => row.kind === 'said_paid')!.details).toMatchObject({ amountSen: meiShare, payerName: 'Fariq', actorName: 'Mei' });
    expect((await billLines(aina)).find(row => row.kind === 'guest_added')!.details).toMatchObject({ subjectName: 'Uncle Lim', amountSen: 3000 });
    expect((await billLines(aina)).find(row => row.kind === 'bill_added')!.details).toMatchObject({ actorName: 'Fariq', amountSen: 27550 });
  });

  it('records payments by hand, not yet, undo and Remind', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '90' });
    await closeBill(t.db, aina, billId);
    await markPaid(t.db, aina, billId, memberKey(pid(fariq)));
    await undoPaid(t.db, aina, billId, memberKey(pid(fariq)));
    await markIPaid(t.db, fariq, billId);
    await notYet(t.db, aina, billId, memberKey(pid(fariq)));
    await remindNow(await mailDeps(), aina, billId, memberKey(pid(fariq)), now);
    expect(await kinds(fariq)).toEqual(['reminded', 'not_yet', 'said_paid', 'payment_undone', 'marked_paid', 'bill_closed']);
    expect(await kinds(aina)).toEqual(['reminded', 'not_yet', 'said_paid', 'payment_undone', 'marked_paid', 'bill_closed', 'bill_added']);
    expect(await kinds(mei)).toEqual(['bill_closed']);
    expect((await billLines(fariq))[0].details).toMatchObject({ amountSen: 3000, subjectUserId: fariq.id, actorName: 'Aina' });

    // When the organiser marks a payment on someone else's bill, the payer hears about it too.
    const meiPaid = await billFor(t.db, mei, eventId, { splitMode: 'equal', total: '30', description: 'Bubble tea' });
    await closeBill(t.db, aina, meiPaid);
    await markPaid(t.db, aina, meiPaid, memberKey(pid(fariq)));
    for (const who of [aina, fariq, mei]) expect((await kinds(who))[0]).toBe('marked_paid');
  });

  it('records an automatic reminder only once it is sent', async () => {
    const { aina, fariq } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '60' });
    await closeBill(t.db, aina, billId);
    await t.db.update(bills).set({ closedAt: new Date(now.getTime() - 4 * 24 * 60 * 60 * 1000) }).where(eq(bills.id, billId));
    await sendDueReminders(await mailDeps(async () => { throw new Error('smtp down'); }), now);
    expect(await kinds(fariq)).not.toContain('auto_reminder');
    await sendDueReminders(await mailDeps(), new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000));
    const reminded = (await billLines(fariq)).filter(row => row.kind === 'auto_reminder');
    expect(reminded).toHaveLength(1);
    expect(reminded[0]).toMatchObject({ actorUserId: null, eventId: null, details: { amountSen: 3000 } });
  });

  it('writes nothing for an action that is refused', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const billId = await billFor(t.db, aina, eventId);
    await enterMeal(t.db, mei, billId, '40');
    const before = (await listActivity(t.db, aina)).rows.length;
    expect((await refusal(approveMeal(t.db, aina, billId, memberKey(pid(mei)), 3900))).kind).toBe('conflict');
    expect((await listActivity(t.db, aina)).rows).toHaveLength(before);

    const equal = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '90', description: 'Bubble tea' });
    await closeBill(t.db, aina, equal);
    await markIPaid(t.db, fariq, equal);
    const saidPaid = (await kinds(fariq)).filter(kind => kind === 'said_paid').length;
    expect((await refusal(markIPaid(t.db, fariq, equal))).kind).toBe('conflict');
    expect((await kinds(fariq)).filter(kind => kind === 'said_paid')).toHaveLength(saidPaid);
  });

  it('gives one line to someone who is actor, subject and organiser', async () => {
    const { aina, fariq } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq]);
    const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '60' });
    await markNotOnBill(t.db, aina, billId, memberKey(pid(aina)));
    await closeBill(t.db, aina, billId);
    const ainas = await kinds(aina);
    expect(ainas.filter(kind => kind === 'removed_from_bill')).toHaveLength(1);
    expect(ainas.filter(kind => kind === 'bill_closed')).toHaveLength(1);
    expect((await billLines(aina)).find(row => row.kind === 'removed_from_bill')!.details).toMatchObject({ subjectUserId: aina.id, actorName: 'Aina' });
  });

  it('tells the payer when the organiser settles or reminds about money owed to them', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const billId = await billFor(t.db, mei, eventId, { splitMode: 'equal', total: '30', description: 'Bubble tea' });
    await closeBill(t.db, aina, billId);
    await markIPaid(t.db, fariq, billId);
    await notYet(t.db, aina, billId, memberKey(pid(fariq)));
    await markIPaid(t.db, fariq, billId);
    await confirmPaid(t.db, aina, billId, memberKey(pid(fariq)));
    await undoPaid(t.db, aina, billId, memberKey(pid(fariq)));
    await remindNow(await mailDeps(), aina, billId, memberKey(pid(fariq)), now);
    expect(await kinds(mei)).toEqual(['reminded', 'payment_undone', 'payment_confirmed', 'said_paid', 'not_yet', 'said_paid', 'bill_closed', 'bill_added']);
    // Each line knows whose money it is, so it can say who hasn't received it.
    expect((await billLines(fariq)).find(row => row.kind === 'not_yet')!.details).toMatchObject({ payerUserId: mei.id, payerName: 'Mei' });
  });
});
