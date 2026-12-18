import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { refusal } from './helpers/rules';
import { addGuest, approveMeal, enterMealFor } from '../../src/lib/bills/write';
import { closeBill, confirmPaid, markIPaid } from '../../src/lib/bills/settle';
import { getBillForUser, getBillsDashboard } from '../../src/lib/bills/read';
import { leaveEvent } from '../../src/lib/membership';
import type { SessionUser } from '../../src/lib/session';

/** The event's Bills page: everything about its bills on one screen, as the viewer sees it. */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const people = async () => ({
  aina: await addUser(t.db, 'Aina'), fariq: await addUser(t.db, 'Fariq'), mei: await addUser(t.db, 'Mei'), sam: await addUser(t.db, 'Sam'),
});
const member = (participantId: string) => `member:${participantId}`;
const dashboard = (actor: SessionUser, eventId: string) => getBillsDashboard(t.db, actor, eventId);

/** An equal-split bill of RM 90.00 paid by `payer` and closed: each of the three going owes RM 30.00. */
async function closedBill(eventId: string, payer: SessionUser, description = 'Haidilao SS15') {
  const billId = await billFor(t.db, payer, eventId, { splitMode: 'equal', total: '90.00', description });
  await closeBill(t.db, payer, billId);
  return billId;
}

describe('the bills dashboard', () => {
  it('is empty for an event with no bills', async () => {
    const { aina, fariq } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    expect(await dashboard(fariq, eventId)).toEqual({
      eventId, eventTitle: 'Steamboat Night', bills: [], toSort: [], spentSen: 0, openCount: 0, settledCount: 0, stillOwedSen: 0,
      youOweSen: 0, owedToYouSen: 0, youWaitingSen: 0, debts: [], netted: [], youKey: expect.any(String),
    });
  });

  it('adds up the whole event, and says where you stand', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    await closedBill(eventId, aina);
    await billFor(t.db, aina, eventId, { total: '40.00', description: 'Dessert' });

    const forFariq = await dashboard(fariq, eventId);
    expect(forFariq).toMatchObject({ spentSen: 13000, openCount: 1, settledCount: 0, stillOwedSen: 6000, youOweSen: 3000, owedToYouSen: 0 });
    expect(forFariq.bills.map(b => b.description)).toEqual(['Dessert', 'Haidilao SS15']);

    const forAina = await dashboard(aina, eventId);
    expect(forAina).toMatchObject({ youOweSen: 0, owedToYouSen: 6000 });
  });

  it('lists what still needs you, as Home does, and drops what is finished', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const lunch = await closedBill(eventId, aina, 'Lunch');
    await closedBill(eventId, aina, 'Dinner');
    await markIPaid(t.db, fariq, lunch);
    await confirmPaid(t.db, aina, lunch, member(pid(fariq)));
    const view = await dashboard(fariq, eventId);
    // Fariq has paid for lunch, so only dinner is left for them; both bills stay in the full list.
    expect(view.toSort.map(b => [b.description, b.needsYou])).toEqual([['Dinner', true]]);
    expect(view.bills.map(b => b.description)).toEqual(['Dinner', 'Lunch']);
  });

  it('says who still owes whom, largest first, and counts what is waiting to be confirmed', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const first = await closedBill(eventId, aina, 'Lunch');
    await closedBill(eventId, aina, 'Dinner');
    await markIPaid(t.db, mei, first);

    const view = await dashboard(fariq, eventId);
    expect(view.debts).toEqual([
      {
        debtor: 'Fariq', debtorIsYou: true, payer: 'Aina', payerIsYou: false, amountSen: 6000, billCount: 2, sayPaidCount: 0,
        debtorParticipantId: expect.any(String), payerParticipantId: expect.any(String), owedCount: 2, owedSen: 6000, saysPaidSen: 0,
      },
      {
        debtor: 'Mei', debtorIsYou: false, payer: 'Aina', payerIsYou: false, amountSen: 6000, billCount: 2, sayPaidCount: 1,
        debtorParticipantId: expect.any(String), payerParticipantId: expect.any(String), owedCount: 1, owedSen: 3000, saysPaidSen: 3000,
      },
    ]);
    // What Mei says she paid isn't in "you owe" (only what is still to pay is), but it is in her debts: so it is named apart.
    expect(await dashboard(mei, eventId)).toMatchObject({ youOweSen: 3000, youWaitingSen: 3000 });
    expect(await dashboard(fariq, eventId)).toMatchObject({ youOweSen: 6000, youWaitingSen: 0 });
    expect(await dashboard(aina, eventId)).toMatchObject({ youWaitingSen: 0 });
    // Once the payer confirms, that part is no longer owed.
    await confirmPaid(t.db, aina, first, member(pid(mei)));
    expect(await dashboard(mei, eventId)).toMatchObject({ youOweSen: 3000, youWaitingSen: 0 });
    expect((await dashboard(aina, eventId)).debts.map(d => [d.debtor, d.amountSen, d.payerIsYou])).toEqual([['Fariq', 6000, true], ['Mei', 3000, true]]);
  });

  it('counts a bill as settled once everyone has paid', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const billId = await closedBill(eventId, aina);
    for (const person of [fariq, mei]) {
      await markIPaid(t.db, person, billId);
      await confirmPaid(t.db, aina, billId, member(pid(person)));
    }
    expect(await dashboard(aina, eventId)).toMatchObject({ settledCount: 1, openCount: 0, stillOwedSen: 0, debts: [], toSort: [] });
  });

  it('names someone who is not on Kabooom', async () => {
    const { aina } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, []);
    const billId = await billFor(t.db, aina, eventId, { splitMode: 'by_meal', total: '100.00' });
    await enterMealFor(t.db, aina, billId, pid(aina), '60');
    await addGuest(t.db, aina, billId, 'Uncle Lim', '40');
    const guest = (await getBillForUser(t.db, aina, billId)).people.find(p => p.name === 'Uncle Lim')!;
    await approveMeal(t.db, aina, billId, guest.key, 4000);
    await closeBill(t.db, aina, billId);
    expect((await dashboard(aina, eventId)).debts).toEqual([
      {
        debtor: 'Uncle Lim', debtorIsYou: false, payer: 'Aina', payerIsYou: true, amountSen: 4000, billCount: 1, sayPaidCount: 0,
        debtorParticipantId: null, payerParticipantId: expect.any(String), owedCount: 1, owedSen: 4000, saysPaidSen: 0,
      },
    ]);
  });

  it('keeps naming people who left once they were settled, and is closed to anyone outside the event', async () => {
    const { aina, fariq, mei, sam } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const billId = await closedBill(eventId, aina);
    await markIPaid(t.db, mei, billId);
    await confirmPaid(t.db, aina, billId, member(pid(mei)));
    await leaveEvent(t.db, mei, eventId);
    expect((await dashboard(aina, eventId)).debts.map(d => d.debtor)).toEqual(['Fariq']);
    expect((await refusal(dashboard(sam, eventId))).kind).toBe('not_found');
    expect((await refusal(dashboard(mei, eventId))).kind).toBe('not_found');
  });
});
