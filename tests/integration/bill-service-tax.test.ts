import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { refusal } from './helpers/rules';
import { bills } from '../../src/lib/db/schema';
import { listActivity } from '../../src/lib/activity';
import { activityText } from '../../src/lib/activity-copy';
import { addBill, approveMeal, enterMeal, enterMealFor, updateBill } from '../../src/lib/bills/write';
import { closeBill } from '../../src/lib/bills/settle';
import { getBillForUser } from '../../src/lib/bills/read';
import { sharePartsText } from '../../src/lib/bills/copy';
import { noticeMessage, type Notice } from '../../src/lib/notify';
import type { SessionUser } from '../../src/lib/session';

/** The receipt's service charge and tax: kept on the bill, and used to say how each share comes about. They change no share. */

let t: TestDb;
let aina: SessionUser, fariq: SessionUser, mei: SessionUser;

beforeAll(async () => {
  t = await createTestDb();
  aina = await addUser(t.db, 'Aina');
  fariq = await addUser(t.db, 'Fariq');
  mei = await addUser(t.db, 'Mei');
});
afterAll(async () => { await t.drop(); });

const freshEvent = () => eventWithMembers(t.db, aina, [fariq, mei]);
const member = (participantId: string) => `member:${participantId}`;
const view = (actor: SessionUser, billId: string) => getBillForUser(t.db, actor, billId);

/** Aina, Fariq and Mei ate RM 100.00 of food between them: 50, 30 and 20. The receipt: service charge RM 10.00 and tax RM 6.60, RM 116.60. */
async function closedWithExtras(opts: { splitMode?: 'by_meal' | 'equal'; service?: string; tax?: string; total?: string } = {}) {
  const { eventId, pid } = await freshEvent();
  const billId = await billFor(t.db, aina, eventId, { total: opts.total ?? '116.60', service: opts.service ?? '10.00', tax: opts.tax ?? '6.60', splitMode: opts.splitMode ?? 'by_meal' });
  if ((opts.splitMode ?? 'by_meal') === 'by_meal') {
    await enterMealFor(t.db, aina, billId, pid(aina), '50');
    await enterMeal(t.db, fariq, billId, '30');
    await approveMeal(t.db, aina, billId, member(pid(fariq)), 3000);
    await enterMealFor(t.db, aina, billId, pid(mei), '20');
  }
  const outbox: Notice[] = [];
  await closeBill(t.db, aina, billId, outbox);
  return { eventId, billId, outbox, pid };
}

describe('adding a bill with a service charge and tax', () => {
  it('keeps them as the receipt listed them, and shows them', async () => {
    const { eventId } = await freshEvent();
    const billId = await billFor(t.db, aina, eventId, { total: '116.60', service: '10.00', tax: '6.60' });
    const [row] = await t.db.select().from(bills).where(eq(bills.id, billId));
    expect([row.serviceMinor, row.taxMinor]).toEqual([1000, 660]);
    expect(await view(aina, billId)).toMatchObject({ serviceMinor: 1000, taxMinor: 660 });
  });

  it('keeps nothing for a blank or zero one', async () => {
    const { eventId } = await freshEvent();
    const billId = await billFor(t.db, aina, eventId, { service: '', tax: '0.00' });
    expect(await view(aina, billId)).toMatchObject({ serviceMinor: null, taxMinor: null });
    const plain = await billFor(t.db, aina, eventId);
    expect(await view(aina, plain)).toMatchObject({ serviceMinor: null, taxMinor: null });
  });

  it('refuses an amount that is not one, or that comes to more than the total, beside its box', async () => {
    const { eventId } = await freshEvent();
    const input = { description: 'Dinner', total: '100.00', splitMode: 'by_meal' as const };
    expect(await refusal(addBill(t.db, aina, eventId, { ...input, service: 'lots' }))).toMatchObject({ kind: 'validation', fields: { service: 'Enter the service charge, like 25.00.' } });
    expect(await refusal(addBill(t.db, aina, eventId, { ...input, tax: '-5' }))).toMatchObject({ kind: 'validation', fields: { tax: 'Enter the tax, like 15.00.' } });
    expect(await refusal(addBill(t.db, aina, eventId, { ...input, service: '80.00', tax: '30.00' })))
      .toMatchObject({ kind: 'validation', fields: { tax: 'The service charge and tax come to RM 110.00, more than the total.' } });
    expect(await refusal(addBill(t.db, aina, eventId, { ...input, service: '100.01' })))
      .toMatchObject({ kind: 'validation', fields: { service: 'The service charge and tax come to RM 100.01, more than the total.' } });
    // The whole total as service charge is allowed by the arithmetic; only more is refused.
    await expect(addBill(t.db, aina, eventId, { ...input, service: '100.00' })).resolves.toBeTruthy();
  });

  it('reads them in the bill\'s own currency', async () => {
    const { eventId } = await freshEvent();
    const { id } = await addBill(t.db, aina, eventId, { description: 'Berghotel', total: '54.50', currency: 'CHF', ringgit: '267.30', splitMode: 'by_meal', service: '4.50' });
    expect(await view(aina, id)).toMatchObject({ currency: 'CHF', serviceMinor: 450, taxMinor: null });
    expect(await refusal(addBill(t.db, aina, eventId, { description: 'Berghotel', total: '54.50', currency: 'CHF', ringgit: '267.30', splitMode: 'by_meal', tax: '60.00' })))
      .toMatchObject({ kind: 'validation', fields: { tax: 'The service charge and tax come to CHF 60.00, more than the total.' } });
  });

  it('is backed by the database: more than the total cannot be stored at all', async () => {
    const { eventId } = await freshEvent();
    const billId = await billFor(t.db, aina, eventId, { total: '100.00' });
    await expect(t.db.update(bills).set({ serviceMinor: 9000, taxMinor: 2000 }).where(eq(bills.id, billId))).rejects.toThrow();
    await expect(t.db.update(bills).set({ serviceMinor: -1 }).where(eq(bills.id, billId))).rejects.toThrow();
    await expect(t.db.execute(sql`select 1`)).resolves.toBeTruthy();
  });
});

describe('editing a bill\'s service charge and tax', () => {
  it('changes them, takes them off with a blank, and leaves them when not mentioned', async () => {
    const { eventId } = await freshEvent();
    const billId = await billFor(t.db, aina, eventId, { total: '116.60', service: '10.00', tax: '6.60' });
    await updateBill(t.db, aina, billId, { description: 'Dinner' });
    expect(await view(aina, billId)).toMatchObject({ serviceMinor: 1000, taxMinor: 660 });
    await updateBill(t.db, aina, billId, { service: '11.00' });
    expect(await view(aina, billId)).toMatchObject({ serviceMinor: 1100, taxMinor: 660 });
    await updateBill(t.db, aina, billId, { service: '', tax: '' });
    expect(await view(aina, billId)).toMatchObject({ serviceMinor: null, taxMinor: null });
  });

  it("says what changed in the organiser's notifications", async () => {
    const { eventId } = await freshEvent();
    const billId = await billFor(t.db, aina, eventId, { total: '116.60' });
    await updateBill(t.db, aina, billId, { service: '10.00', tax: '6.60' });
    await updateBill(t.db, aina, billId, { tax: '' });
    const lines = (await listActivity(t.db, aina)).rows.filter(row => row.kind === 'bill_edited' && row.billId === billId).map(row => activityText(row, aina.id));
    expect(lines).toEqual([
      expect.stringContaining('tax RM 6.60 → none'),
      expect.stringContaining('service charge none → RM 10.00; tax none → RM 6.60'),
    ]);
  });

  it('refuses a total that would be less than the service charge and tax, and extras that pass the total', async () => {
    const { eventId } = await freshEvent();
    const billId = await billFor(t.db, aina, eventId, { total: '116.60', service: '10.00', tax: '6.60' });
    expect(await refusal(updateBill(t.db, aina, billId, { total: '15.00' })))
      .toMatchObject({ kind: 'validation', fields: { tax: 'The service charge and tax come to RM 16.60, more than the total.' } });
    expect(await refusal(updateBill(t.db, aina, billId, { service: '120.00' })))
      .toMatchObject({ kind: 'validation', fields: { tax: 'The service charge and tax come to RM 126.60, more than the total.' } });
    expect(await view(aina, billId)).toMatchObject({ serviceMinor: 1000, taxMinor: 660, totalSen: 11660 });
  });
});

describe('how a closed bill says each share comes about', () => {
  it('splits each share into meal, service charge and tax, adding up to the share to the sen', async () => {
    const { billId } = await closedWithExtras();
    const v = await view(aina, billId);
    const byName = Object.fromEntries(v.people.map(p => [p.name, p]));
    expect(byName.Aina.share!.amountSen).toBe(5830);
    expect(byName.Aina.parts).toEqual({ meal: 5000, service: 500, tax: 330, other: 0 });
    expect(byName.Fariq.parts).toEqual({ meal: 3000, service: 300, tax: 198, other: 0 });
    expect(byName.Mei.parts).toEqual({ meal: 2000, service: 200, tax: 132, other: 0 });
    for (const person of v.people) {
      const { meal, service, tax, other } = person.parts!;
      expect(meal + service + tax + other).toBe(person.share!.amountSen);
    }
    expect(sharePartsText(byName.Fariq.parts!, v.leftover)).toBe('meal RM 30.00 + service charge RM 3.00 + tax RM 1.98');
  });

  it('changes no share: they come out as they would without the service charge and tax', async () => {
    const withExtras = await closedWithExtras();
    const without = await closedWithExtras({ service: '', tax: '' });
    const shares = async (billId: string) => (await view(aina, billId)).people.map(p => [p.name, p.share!.amountSen]);
    expect(await shares(withExtras.billId)).toEqual(await shares(without.billId));
    expect((await view(aina, without.billId)).people.every(p => p.parts === null)).toBe(true);
  });

  it("keeps the receipt's rounding apart, and still adds up", async () => {
    // RM 100.00 of food + 10.00 + 6.60 = 116.60, rounded up to 116.65 on the receipt.
    const { billId } = await closedWithExtras({ total: '116.65' });
    const v = await view(aina, billId);
    for (const person of v.people) {
      const { meal, service, tax, other } = person.parts!;
      expect(meal + service + tax + other).toBe(person.share!.amountSen);
      expect(other).toBeLessThanOrEqual(3);
    }
    expect(v.leftover).toBe('rounding');
    expect(v.people.reduce((sum, p) => sum + p.share!.amountSen, 0)).toBe(11665);
  });

  it('works for an equal split too', async () => {
    const { billId } = await closedWithExtras({ splitMode: 'equal' });
    const v = await view(aina, billId);
    expect(v.people).toHaveLength(3);
    for (const person of v.people) {
      const { meal, service, tax, other } = person.parts!;
      expect(meal + service + tax + other).toBe(person.share!.amountSen);
      expect(other).toBe(0);
      expect(service).toBeGreaterThan(0);
      expect(meal).toBeGreaterThan(service);
    }
  });

  it('says nothing for a bill in another currency, where the shares are not in the receipt\'s money', async () => {
    const { eventId, pid } = await freshEvent();
    const { id } = await addBill(t.db, aina, eventId, { description: 'Berghotel', total: '54.50', currency: 'CHF', ringgit: '267.30', splitMode: 'by_meal', service: '4.50' });
    await enterMealFor(t.db, aina, id, pid(aina), '30');
    await enterMealFor(t.db, aina, id, pid(fariq), '20');
    await enterMealFor(t.db, aina, id, pid(mei), '0.01');
    await closeBill(t.db, aina, id);
    expect((await view(aina, id)).people.every(p => p.parts === null)).toBe(true);
  });

  it("tells each person who owes how their share comes about, in the email", async () => {
    const { billId, outbox, eventId } = await closedWithExtras();
    const closed = outbox.find(notice => notice.kind === 'bill_closed');
    expect(closed).toBeDefined();
    if (closed?.kind !== 'bill_closed') throw new Error('not a bill_closed notice');
    expect(Object.keys(closed.breakdowns ?? {}).sort()).toEqual([fariq.id, mei.id].sort());
    const message = noticeMessage(closed, fariq.id, 'https://kabooom.test');
    expect(message.lines).toEqual(['You owe Aina RM 34.98.', 'That is meal RM 30.00 + service charge RM 3.00 + tax RM 1.98.']);
    expect(message.link).toBe(`https://kabooom.test/events/${eventId}/bills/${billId}`);
  });

  it('keeps the email as it was when there is nothing to break down', async () => {
    const { outbox } = await closedWithExtras({ service: '', tax: '' });
    const closed = outbox.find(notice => notice.kind === 'bill_closed');
    if (closed?.kind !== 'bill_closed') throw new Error('not a bill_closed notice');
    expect(closed.breakdowns).toBeUndefined();
    expect(noticeMessage(closed, fariq.id, 'https://kabooom.test').lines).toEqual(['You owe Aina RM 34.98.']);
  });
});
