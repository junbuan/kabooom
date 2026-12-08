import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { count, eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { refusal } from './helpers/rules';
import { getBillForUser, getBillSlip } from '../../src/lib/bills/read';
import { closeBill, confirmPaid, markIPaid, markPaid, notYet, reopenBill } from '../../src/lib/bills/settle';
import { bills, billSlips } from '../../src/lib/db/schema';
import { PHOTO_REFUSED } from '../../src/lib/messages';
import { MAX_PHOTO_BYTES } from '../../src/lib/receipts/photo';
import type { Notice } from '../../src/lib/notify';
import type { SessionUser } from '../../src/lib/session';

/** A transfer slip attached to "I've paid" (review #21). */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const member = (participantId: string) => `member:${participantId}`;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('pretend this is a picture of a transfer')]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('a different picture')]);
/** How many slips are waiting on one bill (every test makes a bill of its own, in a database shared by the file). */
const slipsOn = async (billId: string) => (await t.db.select({ n: count() }).from(billSlips).where(eq(billSlips.billId, billId)))[0].n;

/** Aina organises and pays an equal split with Fariq and Mei, closed: Fariq and Mei each owe Aina RM 30.00. */
async function closedBill() {
  const [aina, fariq, mei, sam] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei'), await addUser(t.db, 'Sam')];
  const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei, sam]);
  const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '120.00' });
  await closeBill(t.db, aina, billId);
  return { aina, fariq, mei, sam, eventId, pid, billId };
}
const slipOf = (who: SessionUser, billId: string, ofWho: string, eventId?: string) => getBillSlip(t.db, who, billId, ofWho, eventId);

describe('saying "I\'ve paid" with a slip', () => {
  it('keeps the photo, and the payer says so on the bill', async () => {
    const { aina, fariq, billId, eventId, pid } = await closedBill();
    const outbox: Notice[] = [];
    await markIPaid(t.db, fariq, billId, outbox, PNG);

    expect(await slipOf(aina, billId, member(pid(fariq)), eventId)).toEqual({ contentType: 'image/png', data: PNG });
    const asAina = await getBillForUser(t.db, aina, billId);
    expect(asAina.people.find(p => p.name === 'Fariq')).toMatchObject({ hasSlip: true, share: { paymentStatus: 'says_paid' } });
    expect(asAina.people.find(p => p.name === 'Mei')!.hasSlip).toBe(false);
    // The payer is told as before.
    expect(outbox).toMatchObject([{ kind: 'said_paid', to: [aina.id] }]);
  });

  it('works as before with no slip, or an empty one', async () => {
    const { aina, fariq, mei, billId, pid } = await closedBill();
    await markIPaid(t.db, fariq, billId);
    await markIPaid(t.db, mei, billId, undefined, new Uint8Array());
    expect(await slipsOn(billId)).toBe(0);
    const view = await getBillForUser(t.db, aina, billId);
    expect(view.people.filter(p => p.share?.paymentStatus === 'says_paid').map(p => p.name)).toEqual(['Fariq', 'Mei']);
    expect(await slipOf(aina, billId, member(pid(fariq)))).toBeNull();
  });

  it('keeps the type its bytes show, whatever it was called', async () => {
    const { aina, fariq, billId, pid } = await closedBill();
    await markIPaid(t.db, fariq, billId, undefined, JPEG);
    expect((await slipOf(aina, billId, member(pid(fariq))))?.contentType).toBe('image/jpeg');
  });

  it("refuses a file that isn't a photo, or is too big, and nothing is said to have been paid", async () => {
    const { aina, fariq, billId } = await closedBill();
    const notAPhoto = Buffer.from('<html><script>alert(1)</script></html>');
    const tooBig = Buffer.concat([PNG, Buffer.alloc(MAX_PHOTO_BYTES)]);
    for (const bad of [notAPhoto, tooBig]) {
      expect(await refusal(markIPaid(t.db, fariq, billId, undefined, bad))).toMatchObject({ kind: 'validation', message: PHOTO_REFUSED });
    }
    expect((await getBillForUser(t.db, aina, billId)).people.find(p => p.name === 'Fariq')!.share?.paymentStatus).toBe('owed');
    expect(await slipsOn(billId)).toBe(0);
  });

  it('takes the newest slip when payment is said again after "Not yet"', async () => {
    const { aina, fariq, billId, pid } = await closedBill();
    await markIPaid(t.db, fariq, billId, undefined, PNG);
    await notYet(t.db, aina, billId, member(pid(fariq)));
    await markIPaid(t.db, fariq, billId, undefined, JPEG);
    expect((await slipOf(aina, billId, member(pid(fariq))))?.contentType).toBe('image/jpeg');
    expect(await slipsOn(billId)).toBe(1);
  });
});

describe('who may see it', () => {
  it('is the person who sent it, the payer and the organiser; nobody else, and not on the bill for anyone else', async () => {
    const [aina, fariq, mei, sam, zed] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei'), await addUser(t.db, 'Sam'), await addUser(t.db, 'Zed')];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei, sam]);
    // Mei pays this one, so the organiser (Aina) is neither the payer nor the sender.
    const billId = await billFor(t.db, mei, eventId, { splitMode: 'equal', total: '120.00' });
    await closeBill(t.db, mei, billId);
    await markIPaid(t.db, fariq, billId, undefined, PNG);
    const key = member(pid(fariq));

    for (const who of [fariq, mei, aina]) expect(await slipOf(who, billId, key, eventId), who.name).toEqual({ contentType: 'image/png', data: PNG });
    // Another member, and someone outside the event, are told nothing exists.
    expect((await refusal(slipOf(sam, billId, key, eventId))).kind).toBe('not_found');
    expect((await refusal(slipOf(zed, billId, key, eventId))).kind).toBe('not_found');
    // Under another event's address, or with a made-up or a guest's key, it is not found either.
    const other = await eventWithMembers(t.db, aina, [fariq]);
    expect((await refusal(slipOf(aina, billId, key, other.eventId))).kind).toBe('not_found');
    expect((await refusal(slipOf(aina, billId, 'nonsense'))).kind).toBe('not_found');
    expect((await refusal(slipOf(aina, billId, 'guest:abc'))).kind).toBe('not_found');

    // And the bill only says there is one to those three.
    expect((await getBillForUser(t.db, fariq, billId)).people.find(p => p.name === 'Fariq')!.hasSlip).toBe(true);
    expect((await getBillForUser(t.db, aina, billId)).people.find(p => p.name === 'Fariq')!.hasSlip).toBe(true);
    expect((await getBillForUser(t.db, sam, billId)).people.find(p => p.name === 'Fariq')!.hasSlip).toBe(false);
  });
});

describe('how long it is kept', () => {
  it('goes when the payer says "Got it", or "Not yet"', async () => {
    const { aina, fariq, mei, billId, pid } = await closedBill();
    await markIPaid(t.db, fariq, billId, undefined, PNG);
    await markIPaid(t.db, mei, billId, undefined, PNG);
    expect(await slipsOn(billId)).toBe(2);
    await confirmPaid(t.db, aina, billId, member(pid(fariq)));
    expect(await slipsOn(billId)).toBe(1);
    await notYet(t.db, aina, billId, member(pid(mei)));
    expect(await slipsOn(billId)).toBe(0);
    expect(await slipOf(aina, billId, member(pid(fariq)))).toBeNull();
  });

  it('is not what reopening depends on: a payment said with a slip still stops the bill being reopened', async () => {
    const { aina, fariq, billId } = await closedBill();
    await markIPaid(t.db, fariq, billId, undefined, PNG);
    expect((await refusal(reopenBill(t.db, aina, billId))).kind).toBe('conflict');
  });

  it("is never left behind by its bill: the table's own rule removes it with the bill", async () => {
    const { fariq, billId } = await closedBill();
    await markIPaid(t.db, fariq, billId, undefined, PNG);
    expect(await slipsOn(billId)).toBe(1);
    // No rule deletes a closed bill while a payment is waiting to be answered; the database still would, whole.
    await t.db.delete(bills).where(eq(bills.id, billId));
    expect(await slipsOn(billId)).toBe(0);
  });

  it('has nothing to do with a share the payer marked paid by hand', async () => {
    const { aina, fariq, billId, pid } = await closedBill();
    await markPaid(t.db, aina, billId, member(pid(fariq)));
    expect(await slipsOn(billId)).toBe(0);
  });
});
