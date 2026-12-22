import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { count, eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { refusal } from './helpers/rules';
import { billShares, bills, participants } from '../../src/lib/db/schema';
import { newId } from '../../src/lib/ids';
import { addGuest, approveMeal, enterMeal, enterMealFor, markNotOnBill, sendBack, updateBill } from '../../src/lib/bills/write';
import { closeBill, confirmPaid, markIPaid, markPaid, notYet, reopenBill, undoPaid } from '../../src/lib/bills/settle';
import { leaveEvent } from '../../src/lib/membership';
import { getBillForUser, listBillsForEvent, type BillView } from '../../src/lib/bills/read';
import { getPayDetails, saveProfile } from '../../src/lib/profiles';
import type { SessionUser } from '../../src/lib/session';

let t: TestDb;
let aina: SessionUser, fariq: SessionUser, junHao: SessionUser, mei: SessionUser;

beforeAll(async () => {
  t = await createTestDb();
  aina = await addUser(t.db, 'Aina');
  fariq = await addUser(t.db, 'Fariq');
  junHao = await addUser(t.db, 'Jun Hao');
  mei = await addUser(t.db, 'Mei');
});
afterAll(async () => { await t.drop(); });

/** A fresh event: Aina organises it; Fariq, Jun Hao and Mei have joined, in that order. */
const freshEvent = () => eventWithMembers(t.db, aina, [fariq, junHao, mei]);
const member = (participantId: string) => `member:${participantId}`;
const view = (actor: SessionUser, billId: string) => getBillForUser(t.db, actor, billId);
const shares = (v: BillView) => v.people.map(p => [p.name, p.share?.amountSen, p.share?.paymentStatus]);
const shareOf = (v: BillView, name: string) => v.people.find(p => p.name === name)?.share ?? null;

/**
 * The design's worked example (spec §7), ready to close: RM 275.50, with meals Aina 60, Fariq 50,
 * Jun Hao 50, Mei 40 and Uncle Lim (not on Kabooom) 30, all approved. Fariq enters their own meal; the payer enters the rest.
 */
async function designExample(eventId: string, pid: (u: SessionUser) => string, payer = aina): Promise<string> {
  const billId = await billFor(t.db, payer, eventId);
  await enterMealFor(t.db, payer, billId, pid(aina), '60');
  if (payer === fariq) {
    await enterMeal(t.db, fariq, billId, '50');
  } else {
    await enterMeal(t.db, fariq, billId, '50');
    await approveMeal(t.db, payer, billId, member(pid(fariq)), 5000);
  }
  await enterMealFor(t.db, payer, billId, pid(junHao), '50');
  await enterMealFor(t.db, payer, billId, pid(mei), '40');
  await addGuest(t.db, payer, billId, 'Uncle Lim', '30');
  // People not on Kabooom wait for approval like everyone else (spec §6.1).
  const guest = (await getBillForUser(t.db, payer, billId)).people.find(p => p.name === 'Uncle Lim')!;
  await approveMeal(t.db, payer, billId, guest.key, 3000);
  return billId;
}

describe('closing a bill', () => {
  it("closing the design's example gives its shares exactly", async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await designExample(eventId, pid);
    await closeBill(t.db, aina, billId);
    const v = await view(fariq, billId);
    expect(v.status).toBe('closed');
    expect(shares(v)).toEqual([
      ['Aina', 7187, 'paid'], ['Fariq', 5989, 'owed'], ['Jun Hao', 5989, 'owed'], ['Mei', 4791, 'owed'], ['Uncle Lim', 3594, 'owed'],
    ]);
    const [bill] = await t.db.select().from(bills).where(eq(bills.id, billId));
    expect(bill.closedAt).toBeInstanceOf(Date);
    expect((await refusal(closeBill(t.db, aina, billId)))).toMatchObject({ kind: 'conflict', message: 'This bill is closed.' });
  });

  it('closing is refused until everyone is accounted for', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await billFor(t.db, aina, eventId);
    await enterMeal(t.db, aina, billId, '60');
    expect(await refusal(closeBill(t.db, aina, billId))).toMatchObject({
      kind: 'conflict', message: '3 people still need approving or marking as not on this bill.',
    });
    await markNotOnBill(t.db, aina, billId, member(pid(junHao)));
    await markNotOnBill(t.db, aina, billId, member(pid(mei)));
    expect(await refusal(closeBill(t.db, aina, billId))).toMatchObject({
      kind: 'conflict', message: '1 person still needs approving or marking as not on this bill.',
    });
    // Only the payer or the organiser closes.
    expect((await refusal(closeBill(t.db, fariq, billId))).kind).toBe('forbidden');

    const zeros = await billFor(t.db, aina, eventId);
    for (const who of [aina, fariq, junHao, mei]) await enterMealFor(t.db, aina, zeros, pid(who), '0');
    expect(await refusal(closeBill(t.db, aina, zeros))).toMatchObject({
      kind: 'conflict', message: 'Nobody has entered a meal yet. Switch to split equally?',
    });

    const equal = await billFor(t.db, aina, eventId, { splitMode: 'equal' });
    for (const who of [aina, fariq, junHao, mei]) await markNotOnBill(t.db, aina, equal, member(pid(who)));
    expect(await refusal(closeBill(t.db, aina, equal))).toMatchObject({ kind: 'conflict', message: 'Nobody is on this bill.' });
  });

  it('an equal split gives the spare sen to whoever is listed first', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '100.00' });
    await markNotOnBill(t.db, aina, billId, member(pid(mei)));
    await closeBill(t.db, aina, billId);
    expect(shares(await view(mei, billId))).toEqual([['Aina', 3334, 'paid'], ['Fariq', 3333, 'owed'], ['Jun Hao', 3333, 'owed']]);
  });

  it("a payer who didn't eat has no share and is owed by everyone", async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await designExample(eventId, pid);
    await markNotOnBill(t.db, aina, billId, member(pid(aina)));
    await closeBill(t.db, aina, billId);
    const v = await view(aina, billId);
    expect(v.people.map(p => p.name)).toEqual(['Fariq', 'Jun Hao', 'Mei', 'Uncle Lim']);
    expect(v.people.every(p => p.share?.paymentStatus === 'owed')).toBe(true);
    expect(v.people.reduce((sum, p) => sum + p.share!.amountSen, 0)).toBe(27550);
    expect(v.you).toBeNull();
    expect(v.payer).toMatchObject({ name: 'Aina', isYou: true });
  });

  it('a bill reopens only before anyone has paid', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await designExample(eventId, pid);
    await closeBill(t.db, aina, billId);
    expect((await view(aina, billId)).canReopen).toBe(true);
    expect((await view(fariq, billId)).canReopen).toBe(false);
    expect((await refusal(reopenBill(t.db, fariq, billId))).kind).toBe('forbidden');
    await reopenBill(t.db, aina, billId);
    const reopened = await view(aina, billId);
    expect(reopened).toMatchObject({ status: 'open', canReopen: false, closeBlocker: null });
    expect(reopened.people.every(p => p.share === null)).toBe(true);
    expect((await t.db.select({ n: count() }).from(billShares).where(eq(billShares.billId, billId)))[0].n).toBe(0);
    const [bill] = await t.db.select().from(bills).where(eq(bills.id, billId));
    expect(bill.closedAt).toBeNull();
    expect(await refusal(reopenBill(t.db, aina, billId))).toMatchObject({ kind: 'conflict', message: 'This bill is already open.' });

    await closeBill(t.db, aina, billId);
    await markIPaid(t.db, fariq, billId);
    expect((await view(aina, billId)).canReopen).toBe(false);
    expect(await refusal(reopenBill(t.db, aina, billId))).toMatchObject({
      kind: 'conflict', message: "Someone has already paid, so this bill can't be reopened.",
    });
  });

  it('a share of RM 0.00 is settled at close, so nobody is told they owe nothing', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await billFor(t.db, aina, eventId);
    for (const [who, meal] of [[aina, '60'], [fariq, '0'], [junHao, '50'], [mei, '40']] as const) {
      await enterMealFor(t.db, aina, billId, pid(who), meal);
    }
    await closeBill(t.db, aina, billId);
    expect(shareOf(await view(fariq, billId), 'Fariq')).toEqual({ amountSen: 0, paymentStatus: 'paid' });
    expect(await listBillsForEvent(t.db, fariq, eventId)).toMatchObject({ youOweSen: 0, bills: [{ position: { kind: 'paid' } }] });
    expect((await listBillsForEvent(t.db, aina, eventId)).bills[0].position).toEqual({ kind: 'payer_closed', unpaid: 2, toConfirm: 0 });
    expect((await refusal(markIPaid(t.db, fariq, billId))).kind).toBe('conflict');
    // Nobody has really paid yet, so the bill can still be reopened.
    expect((await view(aina, billId)).canReopen).toBe(true);
    await reopenBill(t.db, aina, billId);
    expect((await view(aina, billId)).status).toBe('open');

    // A tiny equal split leaves someone a share of nothing too: RM 0.02 among three.
    const tiny = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '0.02' });
    await markNotOnBill(t.db, aina, tiny, member(pid(mei)));
    await closeBill(t.db, aina, tiny);
    expect(shares(await view(aina, tiny))).toEqual([['Aina', 1, 'paid'], ['Fariq', 1, 'owed'], ['Jun Hao', 0, 'paid']]);
  });

  it('two closes at once make one set of shares', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await designExample(eventId, pid);
    const results = await Promise.allSettled([closeBill(t.db, aina, billId), closeBill(t.db, aina, billId)]);
    expect(results.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(results.find(r => r.status === 'rejected')).toMatchObject({ reason: { kind: 'conflict', message: 'This bill is closed.' } });
    expect((await t.db.select({ n: count() }).from(billShares).where(eq(billShares.billId, billId)))[0].n).toBe(5);
  });

  it('an equal split closed and reopened leaves nobody approved by accident', async () => {
    const { eventId } = await freshEvent();
    const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal' });
    await closeBill(t.db, aina, billId);
    await reopenBill(t.db, aina, billId);
    await updateBill(t.db, aina, billId, { splitMode: 'by_meal' });
    const v = await view(aina, billId);
    expect(v.people.map(p => p.status)).toEqual(['not_entered', 'not_entered', 'not_entered', 'not_entered']);
    expect(v).toMatchObject({ closeBlocker: 'people_left', peopleLeft: 4 });
  });
});

describe('settling up', () => {
  it('settling up moves through owed, says paid and paid', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await designExample(eventId, pid);
    expect(await refusal(markIPaid(t.db, fariq, billId))).toMatchObject({ kind: 'conflict', message: 'This bill is still open.' });
    await closeBill(t.db, aina, billId);

    await markIPaid(t.db, fariq, billId);
    expect(shareOf(await view(fariq, billId), 'Fariq')?.paymentStatus).toBe('says_paid');
    await notYet(t.db, aina, billId, member(pid(fariq)));
    expect(shareOf(await view(fariq, billId), 'Fariq')?.paymentStatus).toBe('owed');
    await markIPaid(t.db, fariq, billId);
    await confirmPaid(t.db, aina, billId, member(pid(fariq)));
    expect(shareOf(await view(fariq, billId), 'Fariq')?.paymentStatus).toBe('paid');

    await markPaid(t.db, aina, billId, member(pid(mei)));
    expect(shareOf(await view(mei, billId), 'Mei')?.paymentStatus).toBe('paid');
    expect((await refusal(markIPaid(t.db, mei, billId))).kind).toBe('conflict');
    expect((await refusal(confirmPaid(t.db, mei, billId, member(pid(junHao))))).kind).toBe('forbidden');
    expect((await refusal(markPaid(t.db, mei, billId, member(pid(junHao))))).kind).toBe('forbidden');
    expect((await refusal(notYet(t.db, junHao, billId, member(pid(fariq))))).kind).toBe('forbidden');
    // Confirming what nobody said, or paying twice, is a conflict.
    expect((await refusal(confirmPaid(t.db, aina, billId, member(pid(junHao))))).kind).toBe('conflict');
    expect((await refusal(markPaid(t.db, aina, billId, member(pid(fariq))))).kind).toBe('conflict');
    expect((await refusal(markPaid(t.db, aina, billId, member(pid(aina))))).kind).toBe('conflict');

    // Someone not on Kabooom can only be marked paid by the payer or the organiser.
    const guest = (await view(aina, billId)).people.find(p => p.name === 'Uncle Lim')!;
    await markPaid(t.db, aina, billId, guest.key);
    expect(shareOf(await view(aina, billId), 'Uncle Lim')?.paymentStatus).toBe('paid');
  });

  it('a payment marked by mistake can be undone, which lets the bill reopen again', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await designExample(eventId, pid);
    await closeBill(t.db, aina, billId);
    // Mark paid by mistake, then undo it.
    await markPaid(t.db, aina, billId, member(pid(mei)));
    expect((await view(aina, billId)).canReopen).toBe(false);
    await undoPaid(t.db, aina, billId, member(pid(mei)));
    expect(shareOf(await view(mei, billId), 'Mei')).toEqual({ amountSen: 4791, paymentStatus: 'owed' });
    expect((await view(aina, billId)).canReopen).toBe(true);
    // Got it by mistake: undoing puts it back to owed, so the person can say they've paid again.
    await markIPaid(t.db, fariq, billId);
    await confirmPaid(t.db, aina, billId, member(pid(fariq)));
    await undoPaid(t.db, aina, billId, member(pid(fariq)));
    expect(shareOf(await view(fariq, billId), 'Fariq')?.paymentStatus).toBe('owed');
    await markIPaid(t.db, fariq, billId);
    // Someone not on Kabooom, and the organiser stepping in on a bill they didn't pay.
    const guest = (await view(aina, billId)).people.find(p => p.name === 'Uncle Lim')!;
    await markPaid(t.db, aina, billId, guest.key);
    await undoPaid(t.db, aina, billId, guest.key);
    expect(shareOf(await view(aina, billId), 'Uncle Lim')?.paymentStatus).toBe('owed');

    // Only a paid share can be undone, never the payer's own, and only by the payer or the organiser.
    expect((await refusal(undoPaid(t.db, aina, billId, member(pid(junHao))))).kind).toBe('conflict');
    expect((await refusal(undoPaid(t.db, aina, billId, member(pid(fariq))))).kind).toBe('conflict');
    expect((await refusal(undoPaid(t.db, aina, billId, member(pid(aina))))).kind).toBe('conflict');
    await markPaid(t.db, aina, billId, member(pid(junHao)));
    expect((await refusal(undoPaid(t.db, mei, billId, member(pid(junHao))))).kind).toBe('forbidden');
    expect((await refusal(undoPaid(t.db, junHao, billId, member(pid(junHao))))).kind).toBe('forbidden');
  });

  // Nobody leaves an event while money ties them to it (membership.ts), so a debt is never put back on someone who has gone, nor
  // owed to them again: they can't open the bill to settle it, and its reminders would follow them.
  it("a payment by or to someone who has left can't be undone", async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await billFor(t.db, junHao, eventId, { splitMode: 'equal', total: '40' });
    await closeBill(t.db, junHao, billId);
    for (const who of [aina, fariq, mei]) await markPaid(t.db, junHao, billId, member(pid(who)));
    await leaveEvent(t.db, fariq, eventId);
    expect(await refusal(undoPaid(t.db, aina, billId, member(pid(fariq))))).toMatchObject({ kind: 'conflict', message: "Fariq has left this event, so this payment can't be undone." });
    expect(shareOf(await view(aina, billId), 'Fariq')?.paymentStatus).toBe('paid');
    // The page doesn't offer it.
    expect((await view(aina, billId)).people.map(p => [p.name, p.canUndo])).toEqual([['Aina', true], ['Fariq', false], ['Jun Hao', false], ['Mei', true]]);
    await undoPaid(t.db, aina, billId, member(pid(mei)));
    await markPaid(t.db, aina, billId, member(pid(mei)));
    // Once the one who paid the bill has gone too, nobody's payment to them can be.
    await leaveEvent(t.db, junHao, eventId);
    expect(await refusal(undoPaid(t.db, aina, billId, member(pid(mei))))).toMatchObject({ kind: 'conflict', message: "Jun Hao has left this event, so this payment can't be undone." });
    expect((await view(aina, billId)).people.some(p => p.canUndo)).toBe(false);
  });

  it('a share of RM 0.00 stays settled: there is nothing to undo', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '0.02' });
    await markNotOnBill(t.db, aina, billId, member(pid(mei)));
    await closeBill(t.db, aina, billId);
    expect((await refusal(undoPaid(t.db, aina, billId, member(pid(junHao))))).kind).toBe('conflict');
  });

  it('the organiser can step in on someone else\'s bill', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await designExample(eventId, pid, fariq);
    await closeBill(t.db, aina, billId);
    const v = await view(fariq, billId);
    expect(v.payer).toMatchObject({ name: 'Fariq', isYou: true });
    expect(shareOf(v, 'Fariq')?.paymentStatus).toBe('paid');
    expect(shareOf(v, 'Aina')).toEqual({ amountSen: 7187, paymentStatus: 'owed' });
    await markIPaid(t.db, mei, billId);
    await confirmPaid(t.db, aina, billId, member(pid(mei)));
    expect(shareOf(await view(mei, billId), 'Mei')?.paymentStatus).toBe('paid');
  });

  it('a meal entered while closing never slips into a closed bill', async () => {
    const { eventId, pid } = await freshEvent();
    for (let round = 0; round < 6; round++) {
      const billId = await designExample(eventId, pid);
      // Whichever starts first usually takes the bill's lock first, so alternating covers both orders.
      const close = () => closeBill(t.db, aina, billId);
      const enter = () => enterMeal(t.db, fariq, billId, '55');
      const [closing, entering] = round % 2 === 0
        ? await Promise.allSettled([close(), enter()])
        : await Promise.allSettled([enter(), close()]).then(([e, c]) => [c, e] as const);
      const v = await view(aina, billId);
      const fariqRow = v.people.find(p => p.name === 'Fariq')!;
      if (v.status === 'closed') {
        // Closed first: the late meal was refused, and the share is the one for the meal that was approved.
        expect(closing.status).toBe('fulfilled');
        expect(entering).toMatchObject({ status: 'rejected', reason: { kind: 'conflict', message: 'This bill is closed.' } });
        expect(fariqRow).toMatchObject({ status: 'approved', mealSen: 5000, share: { amountSen: 5989 } });
      } else {
        // The meal came first: it waits, and closing was refused.
        expect(entering.status).toBe('fulfilled');
        expect(closing).toMatchObject({ status: 'rejected', reason: { kind: 'conflict' } });
        expect(fariqRow).toMatchObject({ status: 'waiting', mealSen: 5500, share: null });
      }
    }
  });

  it('a late joiner changes nothing on a closed bill', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await designExample(eventId, pid);
    await closeBill(t.db, aina, billId);
    const before = await view(aina, billId);
    const late = await addUser(t.db, 'Wei Ling');
    await t.db.insert(participants).values({
      id: newId(), eventId, email: late.email, userId: late.id, role: 'guest', answer: 'going', invitedAt: new Date(Date.now() + 60_000),
    });
    const after = await view(aina, billId);
    expect(after.people).toEqual(before.people);
    const theirs = await view(late, billId);
    expect(theirs.you).toBeNull();
    expect(shares(theirs)).toEqual(shares(before));
    expect((await listBillsForEvent(t.db, late, eventId)).bills[0].position).toEqual({ kind: 'not_on_bill' });
  });
});

describe('the event list', () => {
  it('the event list says where you stand on each bill, and totals what you owe', async () => {
    const { eventId, pid } = await freshEvent();
    const waiting = await billFor(t.db, aina, eventId, { description: 'Bubble tea' });
    await enterMeal(t.db, fariq, waiting, '50');
    const sentBack = await billFor(t.db, aina, eventId, { description: 'Supper' });
    await enterMeal(t.db, fariq, sentBack, '50');
    await sendBack(t.db, aina, sentBack, member(pid(fariq)), 5000, 'you also had the drink');
    const owed = await designExample(eventId, pid);
    await closeBill(t.db, aina, owed);
    const paid = await designExample(eventId, pid);
    await closeBill(t.db, aina, paid);
    await markIPaid(t.db, fariq, paid);
    await confirmPaid(t.db, aina, paid, member(pid(fariq)));

    const forFariq = await listBillsForEvent(t.db, fariq, eventId);
    expect(forFariq.bills.map(b => b.id)).toEqual([paid, owed, sentBack, waiting]);
    expect(forFariq.bills.map(b => b.position)).toEqual([
      { kind: 'paid' },
      { kind: 'owe', amountSen: 5989, payerName: 'Aina' },
      { kind: 'sent_back', note: 'you also had the drink' },
      { kind: 'waiting' },
    ]);
    expect(forFariq.bills[3]).toMatchObject({ description: 'Bubble tea', totalSen: 27550, payerName: 'Aina', splitMode: 'by_meal', status: 'open' });
    expect([forFariq.youOweSen, forFariq.owedToYouSen]).toEqual([5989, 0]);

    const forAina = await listBillsForEvent(t.db, aina, eventId);
    expect(forAina.bills.map(b => b.position)).toEqual([
      { kind: 'payer_closed', unpaid: 3, toConfirm: 0 },
      { kind: 'payer_closed', unpaid: 4, toConfirm: 0 },
      { kind: 'payer_open', waiting: 0, ready: false },
      { kind: 'payer_open', waiting: 1, ready: false },
    ]);
    expect(forAina.owedToYouSen).toBe((5989 + 5989 + 4791 + 3594) + (5989 + 4791 + 3594));
    expect(forAina.youOweSen).toBe(0);

    const forMei = await listBillsForEvent(t.db, mei, eventId);
    expect(forMei.bills.map(b => b.position.kind)).toEqual(['owe', 'owe', 'enter_meal', 'enter_meal']);
    expect(forMei.youOweSen).toBe(4791 * 2);
  });

  it('says when a bill is waiting for the payer to close it, or you are not on it', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await billFor(t.db, fariq, eventId, { splitMode: 'equal' });
    await markNotOnBill(t.db, fariq, billId, member(pid(mei)));
    expect((await listBillsForEvent(t.db, junHao, eventId)).bills[0].position).toEqual({ kind: 'waiting_for_close', payerName: 'Fariq' });
    expect((await listBillsForEvent(t.db, mei, eventId)).bills[0].position).toEqual({ kind: 'not_on_bill' });
    expect((await listBillsForEvent(t.db, fariq, eventId)).bills[0].position).toEqual({ kind: 'payer_open', waiting: 0, ready: true });
    await closeBill(t.db, fariq, billId);
    await markIPaid(t.db, junHao, billId);
    expect((await listBillsForEvent(t.db, junHao, eventId)).bills[0].position).toEqual({ kind: 'says_paid', payerName: 'Fariq' });
    expect((await listBillsForEvent(t.db, mei, eventId)).bills[0].position).toEqual({ kind: 'not_on_bill' });
  });

  it('only members see an event\'s bills', async () => {
    const { eventId } = await freshEvent();
    const stranger = await addUser(t.db, 'Sam');
    expect((await refusal(listBillsForEvent(t.db, stranger, eventId))).kind).toBe('not_found');
  });
});

/** Edit profile's Save with only "How to pay me" changed. */
const setPayDetails = (who: SessionUser, payDetails: string) => saveProfile(t.db, who, { payDetails, qr: 'keep', autoReminders: true });

describe('how to pay me', () => {
  it('how to pay me is saved, limited and shown to people who owe', async () => {
    expect(await getPayDetails(t.db, aina.id)).toBe('');
    await setPayDetails(aina, '  DuitNow 012-345 6789  ');
    expect(await getPayDetails(t.db, aina.id)).toBe('DuitNow 012-345 6789');
    await setPayDetails(aina, 'DuitNow 012-345 6789 · Maybank 1140 1234 5678');
    expect(await getPayDetails(t.db, aina.id)).toBe('DuitNow 012-345 6789 · Maybank 1140 1234 5678');
    expect(await refusal(setPayDetails(aina, 'x'.repeat(601)))).toMatchObject({
      kind: 'validation', message: 'Keep it to 600 characters or fewer.', fields: { payDetails: 'Keep it to 600 characters or fewer.' },
    });
    await setPayDetails(aina, 'x'.repeat(600));
    // Several ways to pay, one to a line (review suggestion 13): the line breaks are kept, in the one form, whatever sent them.
    await setPayDetails(aina, 'DuitNow 012-345 6789\r\nMaybank 1140 1234 5678\r\n');
    expect(await getPayDetails(t.db, aina.id)).toBe('DuitNow 012-345 6789\nMaybank 1140 1234 5678');
    await setPayDetails(aina, 'DuitNow 012-345 6789');

    const { eventId, pid } = await freshEvent();
    const billId = await designExample(eventId, pid);
    await closeBill(t.db, aina, billId);
    expect((await view(fariq, billId)).payer.payDetails).toBe('DuitNow 012-345 6789');
  });
});
