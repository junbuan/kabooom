import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { getBillForUser, lastBillCurrency, listBillsForEvent } from '../../src/lib/bills/read';
import { billPeople, bills } from '../../src/lib/db/schema';
import { newId } from '../../src/lib/ids';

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
