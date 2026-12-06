import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { refusal } from './helpers/rules';
import { listActivity } from '../../src/lib/activity';
import { getBillForUser, lastBillCurrency, listBillsForEvent, listPendingBills } from '../../src/lib/bills/read';
import { memberKey } from '../../src/lib/bills/access';
import { enterMeal, approveMeal, updateBill } from '../../src/lib/bills/write';
import { closeBill, reopenBill } from '../../src/lib/bills/settle';
import { getEventRecap } from '../../src/lib/recap';
import { billPeople, billShares, bills } from '../../src/lib/db/schema';
import { newId } from '../../src/lib/ids';
import { RINGGIT_REQUIRED } from '../../src/lib/messages';

/** Bills in other currencies (spec §6): what is stored, added, edited, entered, split and shown. */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

/** A bill row put in directly, for tests of what is stored and read before the rules can add one. */
async function insertBill(eventId: string, payerParticipantId: string, row: { currency: string; foreignTotal: number | null; totalSen: number; createdAt?: Date }) {
  const id = newId();
  await t.db.insert(bills).values({ id, eventId, payerParticipantId, createdByParticipantId: payerParticipantId, description: 'Berghotel', splitMode: 'by_meal', ...row });
  return id;
}

describe("a bill's currency", () => {
  it('is ringgit, with no foreign total, for a bill added as before', async () => {
    const aina = await addUser(t.db, 'Aina');
    const { eventId } = await eventWithMembers(t.db, aina, []);
    const billId = await billFor(t.db, aina, eventId);
    const [row] = await t.db.select().from(bills).where(eq(bills.id, billId));
    expect(row).toMatchObject({ currency: 'MYR', foreignTotal: null, totalSen: 27550 });
  });

  it('is kept in step with its foreign total by the database', async () => {
    const aina = await addUser(t.db, 'Aina');
    const { eventId, pid } = await eventWithMembers(t.db, aina, []);
    await expect(insertBill(eventId, pid(aina), { currency: 'CHF', foreignTotal: null, totalSen: 26730 })).rejects.toMatchObject({ cause: { code: '23514' } });
    await expect(insertBill(eventId, pid(aina), { currency: 'MYR', foreignTotal: 100, totalSen: 100 })).rejects.toMatchObject({ cause: { code: '23514' } });
  });

  it("is read with the bill, and the pool left is in the bill's own currency", async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq]);
    const billId = await insertBill(eventId, pid(aina), { currency: 'CHF', foreignTotal: 5450, totalSen: 26730 });
    await t.db.insert(billPeople).values({ id: newId(), billId, participantId: pid(fariq), mealSen: 2000, status: 'approved' });
    expect(await getBillForUser(t.db, fariq, billId)).toMatchObject({ currency: 'CHF', foreignTotal: 5450, totalSen: 26730, approvedSen: 2000, poolLeftSen: 3450 });
    const listed = (await listBillsForEvent(t.db, aina, eventId)).bills.find(bill => bill.id === billId);
    expect(listed).toMatchObject({ currency: 'CHF', foreignTotal: 5450, totalSen: 26730 });
  });

  it('starts a new bill on the currency of the most recent one in the event', async () => {
    const aina = await addUser(t.db, 'Aina');
    const { eventId, pid } = await eventWithMembers(t.db, aina, []);
    const at = (seconds: number) => new Date(Date.now() + seconds * 1000);
    expect(await lastBillCurrency(t.db, eventId)).toBe('MYR');
    await insertBill(eventId, pid(aina), { currency: 'CHF', foreignTotal: 5450, totalSen: 26730, createdAt: at(1) });
    expect(await lastBillCurrency(t.db, eventId)).toBe('CHF');
    await insertBill(eventId, pid(aina), { currency: 'MYR', foreignTotal: null, totalSen: 4000, createdAt: at(2) });
    expect(await lastBillCurrency(t.db, eventId)).toBe('MYR');
  });
});

describe('adding a bill in another currency', () => {
  it('stores the ringgit amount as the total, with the total in the currency beside it', async () => {
    const aina = await addUser(t.db, 'Aina');
    const { eventId } = await eventWithMembers(t.db, aina, []);
    const billId = await billFor(t.db, aina, eventId, { currency: 'CHF', total: '54.50', ringgit: '267.30' });
    const [row] = await t.db.select().from(bills).where(eq(bills.id, billId));
    expect(row).toMatchObject({ currency: 'CHF', foreignTotal: 5450, totalSen: 26730 });
  });

  it('reads a whole-number currency in whole units', async () => {
    const aina = await addUser(t.db, 'Aina');
    const { eventId } = await eventWithMembers(t.db, aina, []);
    const billId = await billFor(t.db, aina, eventId, { currency: 'JPY', total: '1,000', ringgit: '26.01' });
    const [row] = await t.db.select().from(bills).where(eq(bills.id, billId));
    expect(row).toMatchObject({ currency: 'JPY', foreignTotal: 1000, totalSen: 2601 });
  });

  it('ignores a ringgit amount given for a ringgit bill', async () => {
    const aina = await addUser(t.db, 'Aina');
    const { eventId } = await eventWithMembers(t.db, aina, []);
    const billId = await billFor(t.db, aina, eventId, { currency: 'MYR', total: '40.00', ringgit: '5.00' });
    const [row] = await t.db.select().from(bills).where(eq(bills.id, billId));
    expect(row).toMatchObject({ currency: 'MYR', foreignTotal: null, totalSen: 4000 });
  });

  it('refuses what cannot be a bill, saying why beside the field', async () => {
    const aina = await addUser(t.db, 'Aina');
    const { eventId } = await eventWithMembers(t.db, aina, []);
    const refused = async (input: Parameters<typeof billFor>[3]) => (await refusal(billFor(t.db, aina, eventId, input))).fields;
    expect(await refused({ currency: 'XYZ', total: '10.00' })).toMatchObject({ currency: 'Choose a currency.' });
    expect(await refused({ currency: 'CHF', total: '54.50' })).toMatchObject({ ringgit: RINGGIT_REQUIRED });
    expect(await refused({ currency: 'CHF', total: '54.50', ringgit: '0' })).toMatchObject({ ringgit: 'Enter the amount in ringgit, like 267.30.' });
    expect(await refused({ currency: 'CHF', total: '54.50', ringgit: '100000.00' })).toMatchObject({ ringgit: "That's more than RM 99,999.99." });
    expect(await refused({ currency: 'JPY', total: '12.5', ringgit: '1.00' })).toMatchObject({ total: 'Enter the total as a whole number, like 1,000.' });
    expect(await refused({ currency: 'CHF', total: 'lots', ringgit: '1.00' })).toMatchObject({ total: 'Enter the total, like 54.50.' });
    expect(await refused({ currency: 'CHF', total: '10000000.00', ringgit: '1.00' })).toMatchObject({ total: "That's more than CHF 9,999,999.99." });
  });

  it("writes the organiser's Activity line with both amounts, and a ringgit bill's without a currency", async () => {
    const aina = await addUser(t.db, 'Aina');
    const { eventId } = await eventWithMembers(t.db, aina, []);
    const foreign = await billFor(t.db, aina, eventId, { currency: 'CHF', total: '54.50', ringgit: '267.30' });
    const ringgit = await billFor(t.db, aina, eventId, { total: '40.00' });
    const added = (await listActivity(t.db, aina)).rows.filter(row => row.kind === 'bill_added');
    expect(added.find(row => row.billId === foreign)!.details).toMatchObject({ amountSen: 26730, currency: 'CHF', foreignAmount: 5450 });
    expect(added.find(row => row.billId === ringgit)!.details).not.toHaveProperty('currency');
    expect(added.find(row => row.billId === ringgit)!.details).not.toHaveProperty('foreignAmount');
  });
});

describe('editing a bill in another currency', () => {
  /** A Swiss bill of CHF 54.50 = RM 267.30, with Aina paying and Fariq on the event. */
  async function swissBill() {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    const billId = await billFor(t.db, aina, eventId, { currency: 'CHF', total: '54.50', ringgit: '267.30' });
    const stored = async () => (await t.db.select().from(bills).where(eq(bills.id, billId)))[0];
    return { aina, fariq, eventId, billId, stored };
  }

  it('scales the ringgit amount with the total, and a typed one wins', async () => {
    const { aina, billId, stored } = await swissBill();
    await updateBill(t.db, aina, billId, { total: '60.00' });
    expect(await stored()).toMatchObject({ foreignTotal: 6000, totalSen: 29428 });
    await updateBill(t.db, aina, billId, { total: '54.50', ringgit: '267.30' });
    expect(await stored()).toMatchObject({ foreignTotal: 5450, totalSen: 26730 });
    // The form sends back the ringgit amount it showed. Unchanged text beside a changed total means "scale it".
    await updateBill(t.db, aina, billId, { total: '60.00', ringgit: '267.30' });
    expect(await stored()).toMatchObject({ foreignTotal: 6000, totalSen: 29428 });
    await updateBill(t.db, aina, billId, { total: '60.00', ringgit: '300.00' });
    expect(await stored()).toMatchObject({ foreignTotal: 6000, totalSen: 30000 });
    await updateBill(t.db, aina, billId, { ringgit: '270.00' });
    expect(await stored()).toMatchObject({ foreignTotal: 6000, totalSen: 27000 });
  });

  it('keeps the ringgit amount where it is when only the description changes', async () => {
    const { aina, billId, stored } = await swissBill();
    await updateBill(t.db, aina, billId, { description: 'Berghotel', total: '54.50', ringgit: '267.30' });
    expect(await stored()).toMatchObject({ description: 'Berghotel', foreignTotal: 5450, totalSen: 26730 });
  });

  it('needs a ringgit amount, and keeps the currency it was added in', async () => {
    const { aina, billId, stored } = await swissBill();
    expect((await refusal(updateBill(t.db, aina, billId, { ringgit: '' }))).fields).toMatchObject({ ringgit: RINGGIT_REQUIRED });
    const changed = await refusal(updateBill(t.db, aina, billId, { currency: 'USD' }));
    expect(changed).toMatchObject({ kind: 'conflict', message: "A bill's currency can't be changed. Delete it and add it again." });
    await updateBill(t.db, aina, billId, { currency: 'CHF', description: 'Berghotel' });
    expect(await stored()).toMatchObject({ currency: 'CHF', description: 'Berghotel' });
  });

  it('refuses a scaled amount too large for ringgit, in words that stand alone', async () => {
    // The edit form shows a message only the rule raised at the top of the form, so it names what it is about.
    const { aina, billId } = await swissBill();
    expect((await refusal(updateBill(t.db, aina, billId, { total: '9999999.00' }))).fields).toMatchObject({ total: 'That total is more than RM 99,999.99 in ringgit.' });
  });

  it('ignores a currency and ringgit amount given for a ringgit bill', async () => {
    const aina = await addUser(t.db, 'Aina');
    const { eventId } = await eventWithMembers(t.db, aina, []);
    const billId = await billFor(t.db, aina, eventId);
    await updateBill(t.db, aina, billId, { currency: 'MYR', ringgit: '1.00', total: '300.00' });
    const [row] = await t.db.select().from(bills).where(eq(bills.id, billId));
    expect(row).toMatchObject({ currency: 'MYR', foreignTotal: null, totalSen: 30000 });
  });

  it("holds the total at the largest meal, in the bill's currency", async () => {
    const { aina, fariq, billId } = await swissBill();
    await enterMeal(t.db, fariq, billId, '40.00');
    expect((await refusal(updateBill(t.db, aina, billId, { total: '30.00' }))).fields.total).toContain('CHF 40.00');
  });

  it('says what changed in both currencies, and says nothing when nothing did', async () => {
    const { aina, billId } = await swissBill();
    await updateBill(t.db, aina, billId, { total: '60.00' });
    await updateBill(t.db, aina, billId, { total: '60.00', ringgit: '294.28' });
    const edits = (await listActivity(t.db, aina)).rows.filter(row => row.kind === 'bill_edited' && row.billId === billId);
    expect(edits).toHaveLength(1);
    expect(edits[0].details.changes).toEqual([
      { field: 'total', from: 'CHF 54.50', to: 'CHF 60.00' },
      { field: 'ringgit', from: 'RM 267.30', to: 'RM 294.28' },
    ]);
    expect(edits[0].details.currency).toBe('CHF');
  });
});

describe('meals and settling on a bill in another currency', () => {
  /** A Swiss bill of CHF 54.50 = RM 267.30 on an event of Aina (paying), Fariq and Mei. */
  async function swissEvent(options: { splitMode?: 'by_meal' | 'equal' } = {}) {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const billId = await billFor(t.db, aina, eventId, { currency: 'CHF', total: '54.50', ringgit: '267.30', ...options });
    /** Everyone's share of the closed bill, in sen, by name. */
    const shares = async () => {
      const rows = await t.db.select({ participantId: billPeople.participantId, amountSen: billShares.amountSen })
        .from(billShares).innerJoin(billPeople, eq(billPeople.id, billShares.billPersonId)).where(eq(billShares.billId, billId));
      const names = new Map([[pid(aina), 'Aina'], [pid(fariq), 'Fariq'], [pid(mei), 'Mei']]);
      return Object.fromEntries(rows.map(row => [names.get(row.participantId!), row.amountSen]));
    };
    return { aina, fariq, mei, eventId, pid, billId, shares };
  }

  it('checks a meal against the total in the bill\'s currency, and writes it with that currency', async () => {
    const { fariq, billId } = await swissEvent();
    await enterMeal(t.db, fariq, billId, '20.00');
    const [row] = await t.db.select().from(billPeople).where(eq(billPeople.billId, billId));
    expect(row.mealSen).toBe(2000);
    // CHF 60.00 is more than CHF 54.50, though far less than RM 267.30.
    expect((await refusal(enterMeal(t.db, fariq, billId, '60.00'))).fields).toMatchObject({ meal: "That's more than the whole bill." });
    const line = (await listActivity(t.db, fariq)).rows.find(r => r.kind === 'meal_entered' && r.billId === billId);
    expect(line!.details).toMatchObject({ amountSen: 2000, currency: 'CHF' });
  });

  it('reads a rupiah meal of 50.000 as fifty thousand', async () => {
    const aina = await addUser(t.db, 'Aina');
    const fariq = await addUser(t.db, 'Fariq');
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    const billId = await billFor(t.db, aina, eventId, { currency: 'IDR', total: '1.000.000', ringgit: '227.53' });
    await enterMeal(t.db, fariq, billId, '50.000');
    const [row] = await t.db.select().from(billPeople).where(eq(billPeople.billId, billId));
    expect(row.mealSen).toBe(50000);
    expect((await refusal(enterMeal(t.db, fariq, billId, '12,5'))).fields).toMatchObject({ meal: 'Enter an amount, like 1,000.' });
  });

  it('shares the ringgit total by meals, to the sen', async () => {
    const { aina, fariq, mei, pid, billId, shares } = await swissEvent();
    await enterMeal(t.db, aina, billId, '20.00');
    await enterMeal(t.db, fariq, billId, '30.00');
    await enterMeal(t.db, mei, billId, '4.50');
    await approveMeal(t.db, aina, billId, memberKey(pid(fariq)), 3000);
    await approveMeal(t.db, aina, billId, memberKey(pid(mei)), 450);
    await closeBill(t.db, aina, billId);
    expect(await shares()).toEqual({ Aina: 9809, Fariq: 14714, Mei: 2207 });
    await reopenBill(t.db, aina, billId);
    await closeBill(t.db, aina, billId);
    expect(await shares()).toEqual({ Aina: 9809, Fariq: 14714, Mei: 2207 });
    const [row] = await t.db.select().from(bills).where(eq(bills.id, billId));
    expect(row).toMatchObject({ totalSen: 26730, foreignTotal: 5450 });
  });

  it('shares the ringgit total equally', async () => {
    const { aina, billId, shares } = await swissEvent({ splitMode: 'equal' });
    await closeBill(t.db, aina, billId);
    expect(await shares()).toEqual({ Aina: 8910, Fariq: 8910, Mei: 8910 });
  });

  it('keeps every sum in ringgit', async () => {
    const { aina, fariq, mei, eventId, pid, billId } = await swissEvent();
    await enterMeal(t.db, aina, billId, '20.00');
    await enterMeal(t.db, fariq, billId, '30.00');
    await enterMeal(t.db, mei, billId, '4.50');
    await approveMeal(t.db, aina, billId, memberKey(pid(fariq)), 3000);
    await approveMeal(t.db, aina, billId, memberKey(pid(mei)), 450);
    await closeBill(t.db, aina, billId);
    const forAina = await listPendingBills(t.db, aina);
    expect(forAina.owedToYouSen).toBe(16921);
    expect((await listPendingBills(t.db, fariq)).youOweSen).toBe(14714);
    expect((await getEventRecap(t.db, aina, eventId)).spentSen).toBe(26730);
    await billFor(t.db, aina, eventId, { total: '40.00' });
    expect((await getEventRecap(t.db, aina, eventId)).spentSen).toBe(30730);
  });
});
