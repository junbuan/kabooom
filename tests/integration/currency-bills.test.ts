import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { refusal } from './helpers/rules';
import { listActivity } from '../../src/lib/activity';
import { getBillForUser, lastBillCurrency, listBillsForEvent } from '../../src/lib/bills/read';
import { billPeople, bills } from '../../src/lib/db/schema';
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
