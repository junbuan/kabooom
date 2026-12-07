import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { noDeadlock, someoneAnswering, untilSomeoneWaits } from './helpers/locks';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { refusal } from './helpers/rules';
import { participants } from '../../src/lib/db/schema';
import { addBill, enterMeal, enterMealFor, updateBill } from '../../src/lib/bills/write';
import { closeBill, markIPaid } from '../../src/lib/bills/settle';
import { getBillForUser, listBillsForEvent, listPendingBills } from '../../src/lib/bills/read';
import type { SessionUser } from '../../src/lib/session';

/**
 * Bills and RSVP answers (spec §6.2.4): open bills list Going members and anyone with an entry; closed bills
 * keep exactly their shares, whatever anyone answers later. Answers are set directly here; the rule that
 * changes them comes with the RSVP screens.
 */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const people = async () => ({
  aina: await addUser(t.db, 'Aina'), fariq: await addUser(t.db, 'Fariq'), mei: await addUser(t.db, 'Mei'),
});
const answer = (eventId: string, who: SessionUser, value: string) =>
  t.db.update(participants).set({ answer: value }).where(and(eq(participants.eventId, eventId), eq(participants.userId, who.id)));

describe('bills and answers', () => {
  it("keeps a closed bill's share for someone who now can't go", async () => {
    const { aina, fariq, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '90' });
    await closeBill(t.db, aina, billId);
    await answer(eventId, fariq, 'declined');
    const view = await getBillForUser(t.db, aina, billId);
    expect(view.people.map(p => [p.name, p.share?.amountSen])).toEqual([['Aina', 3000], ['Fariq', 3000], ['Mei', 3000]]);
    expect((await listBillsForEvent(t.db, aina, eventId)).owedToYouSen).toBe(6000);
    expect((await listPendingBills(t.db, fariq)).bills.map(b => b.position)).toEqual([{ kind: 'owe', amountSen: 3000, payerName: 'Aina' }]);
  });

  it('lists Going members on an open bill, keeps anyone who entered a meal, and keeps naming the payer', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const billId = await billFor(t.db, fariq, eventId, { total: '100' });
    await enterMeal(t.db, mei, billId, '30');
    await answer(eventId, mei, 'maybe');
    await answer(eventId, fariq, 'maybe');
    const view = await getBillForUser(t.db, aina, billId);
    expect(view.people.map(p => p.name)).toEqual(['Aina', 'Mei']);
    expect(view.payer.name).toBe('Fariq');
    // Back to Going: the meal entered earlier is still there.
    await answer(eventId, mei, 'going');
    await answer(eventId, mei, 'declined');
    await answer(eventId, mei, 'going');
    expect((await getBillForUser(t.db, aina, billId)).people.find(p => p.name === 'Mei')?.mealSen).toBe(3000);
  });

  it('shares an equal bill only among the people it lists', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    await answer(eventId, mei, 'declined');
    const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '90' });
    await closeBill(t.db, aina, billId);
    expect((await getBillForUser(t.db, aina, billId)).people.map(p => p.share?.amountSen)).toEqual([4500, 4500]);
  });

  it("lets someone who can't go still see and settle a closed bill, but not be chosen as payer", async () => {
    const { aina, fariq } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq]);
    const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '20' });
    await closeBill(t.db, aina, billId);
    await answer(eventId, fariq, 'declined');
    await markIPaid(t.db, fariq, billId);
    expect((await getBillForUser(t.db, fariq, billId)).you?.share?.paymentStatus).toBe('says_paid');
    expect((await refusal(addBill(t.db, aina, eventId, { description: 'Grab', total: '10', splitMode: 'equal', payerParticipantId: pid(fariq) }))).kind).toBe('not_found');
  });

  it("keeps a payer who isn't Going among the payer choices, so editing the bill leaves them the payer", async () => {
    const { aina, fariq, mei } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const billId = await billFor(t.db, fariq, eventId);
    await answer(eventId, fariq, 'maybe');
    await answer(eventId, mei, 'maybe');
    // The Edit form's "Paid by" offers the people going, plus whoever paid, whatever they answered.
    const choices = (await getBillForUser(t.db, fariq, billId)).members.map(m => m.name);
    expect(choices).toEqual(['Aina', 'Fariq']);
    await updateBill(t.db, fariq, billId, { total: '257.50', payerParticipantId: pid(fariq) });
    const after = await getBillForUser(t.db, fariq, billId);
    expect([after.payer.name, after.totalSen, after.canManage]).toEqual(['Fariq', 25750, true]);
    // Someone else who isn't going still can't be made the payer.
    expect((await refusal(updateBill(t.db, fariq, billId, { payerParticipantId: pid(mei) }))).kind).toBe('not_found');
  });

  it('lets the payer enter a meal only for people on the bill', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const billId = await billFor(t.db, aina, eventId);
    await enterMeal(t.db, fariq, billId, '40');
    await answer(eventId, fariq, 'maybe');
    await answer(eventId, mei, 'maybe');
    // Fariq entered a meal, so stays on the bill and can still be entered for.
    await enterMealFor(t.db, aina, billId, pid(fariq), '45');
    // Mei isn't going and has no entry: a stale page can't put Mei on the bill.
    expect(await refusal(enterMealFor(t.db, aina, billId, pid(mei), '30')))
      .toMatchObject({ kind: 'conflict', message: "Mei isn't going, so isn't on this bill." });
    expect((await getBillForUser(t.db, aina, billId)).people.map(p => [p.name, p.mealSen])).toEqual([['Aina', null], ['Fariq', 4500]]);
  });

  it("gives a member who isn't on an open bill no row of their own", async () => {
    const { aina, fariq } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    const billId = await billFor(t.db, aina, eventId);
    await answer(eventId, fariq, 'maybe');
    expect((await getBillForUser(t.db, fariq, billId)).you).toBeNull();
  });
});

describe('adding a bill at the same moment as something else in the event', () => {
  // Locks are the risk here, not the outcome (see helpers/locks.ts): the probe holds a row the way a real change would,
  // then writes an Activity line (which names the event), while adding a bill needs that same row.
  it("doesn't deadlock with the person adding it changing their answer", async () => {
    const { aina, mei } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [mei]);
    // Mei answering: it holds her row, then writes a line about it. The bill she adds names her row as payer and creator.
    const answering = await someoneAnswering(t, { eventId, participantId: pid(mei), userId: mei.id });
    // Her row is held before the bill is added, so adding it is what has to wait for her row.
    const adding = billFor(t.db, mei, eventId);
    const outcomes = Promise.allSettled([answering.done, adding]);
    try {
      await untilSomeoneWaits(t);
    } finally {
      answering.letGo();
    }
    const [answered, added] = await outcomes;
    noDeadlock(answered);
    noDeadlock(added);
    // Neither side has a reason to be refused: the line is written and the bill is there, with Mei as its payer.
    expect(answered.status).toBe('fulfilled');
    expect(added.status).toBe('fulfilled');
    const { value: billId } = added as PromiseFulfilledResult<string>;
    expect((await getBillForUser(t.db, mei, billId)).payer.participantId).toBe(pid(mei));
  });
});
