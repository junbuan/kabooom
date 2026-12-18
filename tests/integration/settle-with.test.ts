import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { listActivity } from '../../src/lib/activity';
import { memberKey } from '../../src/lib/bills/access';
import { getBillForUser, getBillsDashboard } from '../../src/lib/bills/read';
import { closeBill, confirmPaid, markIPaid } from '../../src/lib/bills/settle';
import { settleAsDebtor, settleAsPayer } from '../../src/lib/bills/settle-with';
import { addGuest, approveMeal, enterMealFor, markNotOnBill } from '../../src/lib/bills/write';
import type { Mailer, MailMessage } from '../../src/lib/mail/mailer';
import { deliverNotices, type Notice } from '../../src/lib/notify';
import type { SessionUser } from '../../src/lib/session';

/** "Settle with Aina": one tap across the bills between two people in an event, each bill still moving through its own rule. */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const sent: MailMessage[] = [];
const mailer: Mailer = { kind: 'capture', async send(message) { sent.push(message); } };
beforeEach(() => { sent.length = 0; });

/** Aina, Fariq and Mei at Steamboat Night, and `count` equal bills of RM 90.00 Aina paid and closed (each owes RM 30.00 a bill). */
async function threeBills(count = 3) {
  const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
  const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
  const billIds: string[] = [];
  for (let i = 0; i < count; i++) {
    const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '90.00', description: `Bill ${i + 1}` });
    await closeBill(t.db, aina, billId);
    billIds.push(billId);
  }
  return { aina, fariq, mei, eventId, pid, billIds };
}
const statusOn = async (billId: string, viewer: SessionUser, who: SessionUser) =>
  (await getBillForUser(t.db, viewer, billId)).people.find(p => p.name === who.name)!.share!.paymentStatus;

describe('the one who owes taps "Settle with"', () => {
  it('says they have paid every share they still owe on that payer\'s bills, and no one else\'s', async () => {
    const { aina, fariq, mei, eventId, pid, billIds } = await threeBills();
    const outbox: Notice[] = [];
    expect(await settleAsDebtor(t.db, fariq, eventId, pid(aina), outbox)).toEqual({ count: 3, totalSen: 9000 });
    for (const billId of billIds) {
      expect(await statusOn(billId, aina, fariq)).toBe('says_paid');
      expect(await statusOn(billId, aina, mei)).toBe('owed');
    }
    // Nothing is paid until the payer says it arrived.
    const dash = await getBillsDashboard(t.db, aina, eventId);
    expect(dash.debts.find(d => d.debtor === 'Fariq')).toMatchObject({ amountSen: 9000, sayPaidCount: 3, saysPaidSen: 9000, owedCount: 0, owedSen: 0 });
    // One email for all three, to the payer, naming each bill.
    expect(outbox).toEqual([expect.objectContaining({ kind: 'said_paid_many', amountSen: 9000, to: [aina.id], actorName: 'Fariq' })]);
    await deliverNotices({ db: t.db, mailer, baseUrl: 'https://kabooom.example' }, outbox);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe(aina.email);
    expect(sent[0].subject).toBe("Fariq says they've paid RM 90.00");
    expect(sent[0].text).toContain('Bill 1: RM 30.00');
    expect(sent[0].text).toContain('Bill 3: RM 30.00');
    expect(sent[0].text).toContain(`https://kabooom.example/events/${eventId}/bills`);
  });

  it("writes each bill's line for the payer as the single tap would have", async () => {
    const { aina, fariq, eventId, pid } = await threeBills(2);
    await settleAsDebtor(t.db, fariq, eventId, pid(aina), []);
    const lines = (await listActivity(t.db, aina)).rows.filter(row => row.kind === 'said_paid');
    expect(lines).toHaveLength(2);
    expect(lines.every(line => line.details.amountSen === 3000)).toBe(true);
  });

  it('is one ordinary email when only one bill was settled', async () => {
    const { aina, fariq, eventId, pid } = await threeBills(1);
    const outbox: Notice[] = [];
    expect(await settleAsDebtor(t.db, fariq, eventId, pid(aina), outbox)).toEqual({ count: 1, totalSen: 3000 });
    expect(outbox).toEqual([expect.objectContaining({ kind: 'said_paid', amountSen: 3000 })]);
  });

  it('skips what was already said paid or paid, counts only what it changed, and does it once', async () => {
    const { aina, fariq, eventId, pid, billIds } = await threeBills();
    await markIPaid(t.db, fariq, billIds[0]);
    await markIPaid(t.db, fariq, billIds[1]);
    await confirmPaid(t.db, aina, billIds[1], memberKey(pid(fariq)));
    expect(await settleAsDebtor(t.db, fariq, eventId, pid(aina), [])).toEqual({ count: 1, totalSen: 3000 });
    expect(await settleAsDebtor(t.db, fariq, eventId, pid(aina), [])).toEqual({ count: 0, totalSen: 0 });
    expect(await statusOn(billIds[1], aina, fariq)).toBe('paid');
  });

  it('settles nothing, and emails no one, when there is nothing to settle', async () => {
    const { aina, mei, fariq, eventId, pid } = await threeBills(1);
    const outbox: Notice[] = [];
    // The payer owes themselves nothing, and Fariq paying Mei has no bills between them.
    await expect(settleAsDebtor(t.db, aina, eventId, pid(aina), outbox)).rejects.toMatchObject({ kind: 'forbidden' });
    expect(await settleAsDebtor(t.db, fariq, eventId, pid(mei), outbox)).toEqual({ count: 0, totalSen: 0 });
    expect(outbox).toEqual([]);
  });

  it('is for members of the event', async () => {
    const { aina, eventId, pid } = await threeBills(1);
    const stranger = await addUser(t.db, 'Sam');
    await expect(settleAsDebtor(t.db, stranger, eventId, pid(aina), [])).rejects.toMatchObject({ kind: 'not_found' });
  });

  it('leaves a bill that is still open alone, and one in another event', async () => {
    const { aina, fariq, eventId, pid } = await threeBills(1);
    await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '60.00', description: 'Still open' });
    const other = await eventWithMembers(t.db, aina, [fariq], 'Karaoke');
    const elsewhere = await billFor(t.db, aina, other.eventId, { splitMode: 'equal', total: '40.00', description: 'Karaoke room' });
    await closeBill(t.db, aina, elsewhere);
    expect(await settleAsDebtor(t.db, fariq, eventId, pid(aina), [])).toEqual({ count: 1, totalSen: 3000 });
    expect(await statusOn(elsewhere, aina, fariq)).toBe('owed');
  });
});

describe("the payer's taps", () => {
  it('"Got it" confirms everything the person said they paid, and only that', async () => {
    const { aina, fariq, eventId, pid, billIds } = await threeBills();
    await markIPaid(t.db, fariq, billIds[0]);
    await markIPaid(t.db, fariq, billIds[2]);
    expect(await settleAsPayer(t.db, aina, eventId, pid(fariq), 'confirm')).toEqual({ count: 2, totalSen: 6000 });
    expect(await statusOn(billIds[0], aina, fariq)).toBe('paid');
    expect(await statusOn(billIds[1], aina, fariq)).toBe('owed');
    expect(await statusOn(billIds[2], aina, fariq)).toBe('paid');
    // Fariq hears about each in Notifications, as when each is confirmed alone.
    const lines = (await listActivity(t.db, fariq)).rows.filter(row => row.kind === 'payment_confirmed');
    expect(lines).toHaveLength(2);
  });

  it('"Mark as paid" records what was owed and not said, such as cash, and leaves what was said paid for "Got it"', async () => {
    const { aina, fariq, eventId, pid, billIds } = await threeBills();
    await markIPaid(t.db, fariq, billIds[0]);
    expect(await settleAsPayer(t.db, aina, eventId, pid(fariq), 'mark')).toEqual({ count: 2, totalSen: 6000 });
    expect(await statusOn(billIds[0], aina, fariq)).toBe('says_paid');
    expect(await statusOn(billIds[1], aina, fariq)).toBe('paid');
    expect(await statusOn(billIds[2], aina, fariq)).toBe('paid');
    expect((await listActivity(t.db, fariq)).rows.filter(row => row.kind === 'marked_paid')).toHaveLength(2);
  });

  it("is for the bills the actor paid: someone who owes cannot settle on another's behalf", async () => {
    const { aina, fariq, mei, eventId, pid, billIds } = await threeBills(2);
    await markIPaid(t.db, mei, billIds[0]);
    // Fariq paid none of these bills, so there is nothing of Mei's for him to confirm.
    expect(await settleAsPayer(t.db, fariq, eventId, pid(mei), 'confirm')).toEqual({ count: 0, totalSen: 0 });
    expect(await statusOn(billIds[0], aina, mei)).toBe('says_paid');
    await expect(settleAsPayer(t.db, aina, eventId, pid(aina), 'confirm')).rejects.toMatchObject({ kind: 'forbidden' });
    const stranger = await addUser(t.db, 'Sam');
    await expect(settleAsPayer(t.db, stranger, eventId, pid(mei), 'confirm')).rejects.toMatchObject({ kind: 'not_found' });
  });

  it('does not touch a guest who is not on Kabooom: their rows are bill by bill', async () => {
    const { aina, fariq, mei, eventId, pid } = await threeBills(1);
    const billId = await billFor(t.db, aina, eventId, { total: '100.00', description: 'With a guest' });
    await enterMealFor(t.db, aina, billId, pid(aina), '40');
    await enterMealFor(t.db, aina, billId, pid(fariq), '30');
    await markNotOnBill(t.db, aina, billId, memberKey(pid(mei)));
    await addGuest(t.db, aina, billId, 'Uncle Lim', '30');
    const guest = (await getBillForUser(t.db, aina, billId)).people.find(p => p.name === 'Uncle Lim')!;
    await approveMeal(t.db, aina, billId, guest.key, 3000);
    await closeBill(t.db, aina, billId);
    const guestDebt = (await getBillsDashboard(t.db, aina, eventId)).debts.find(debt => debt.debtor === 'Uncle Lim')!;
    expect(guestDebt).toMatchObject({ debtorParticipantId: null, owedCount: 1, owedSen: 3000 });
    // Marking Fariq's bills paid is about Fariq alone: his two bills, and not the guest's.
    expect(await settleAsPayer(t.db, aina, eventId, pid(fariq), 'mark')).toEqual({ count: 2, totalSen: 6000 });
    expect((await getBillsDashboard(t.db, aina, eventId)).debts.find(debt => debt.debtor === 'Uncle Lim')).toMatchObject({ owedSen: 3000 });
  });
});
