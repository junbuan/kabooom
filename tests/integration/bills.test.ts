import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { count, eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { refusal } from './helpers/rules';
import { billPeople, billPhotos, bills, participants } from '../../src/lib/db/schema';
import { newId } from '../../src/lib/ids';
import {
  addGuest, approveAll, approveMeal, clearMeal, deleteBill, enterGuestMeal, enterMeal, enterMealFor, markNotOnBill, putBack, sendBack, updateBill,
} from '../../src/lib/bills/write';
import { getBillForUser, getBillPhoto, type BillView } from '../../src/lib/bills/read';
import { closeBill } from '../../src/lib/bills/settle';
import type { SessionUser } from '../../src/lib/session';

let t: TestDb;
let aina: SessionUser, fariq: SessionUser, junHao: SessionUser, mei: SessionUser, sam: SessionUser;

beforeAll(async () => {
  t = await createTestDb();
  aina = await addUser(t.db, 'Aina');
  fariq = await addUser(t.db, 'Fariq');
  junHao = await addUser(t.db, 'Jun Hao');
  mei = await addUser(t.db, 'Mei');
  sam = await addUser(t.db, 'Sam');
});
afterAll(async () => { await t.drop(); });

/** A fresh event: Aina organises it; Fariq, Jun Hao and Mei have joined, in that order. Sam is not in it. */
const freshEvent = () => eventWithMembers(t.db, aina, [fariq, junHao, mei]);

const view = (actor: SessionUser, billId: string) => getBillForUser(t.db, actor, billId);
function person(v: BillView, name: string) {
  const found = v.people.find(p => p.name === name);
  if (!found) throw new Error(`${name} is not on the bill`);
  return found;
}
const member = (participantId: string) => `member:${participantId}`;
const rows = async (table: typeof bills | typeof billPhotos | typeof billPeople, where: ReturnType<typeof eq>) =>
  (await t.db.select({ n: count() }).from(table).where(where))[0].n;

/** A few bytes that start like a JPEG. */
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array<number>(200).fill(7)]);

describe('adding a bill', () => {
  it('a member adds a bill they paid', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await billFor(t.db, fariq, eventId);
    const [bill] = await t.db.select().from(bills).where(eq(bills.id, billId));
    expect(bill).toMatchObject({
      eventId, payerParticipantId: pid(fariq), createdByParticipantId: pid(fariq),
      description: 'Haidilao SS15', totalSen: 27550, splitMode: 'by_meal', status: 'open', closedAt: null,
    });
  });

  it('the organiser can name the payer; others cannot', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await billFor(t.db, aina, eventId, { payerParticipantId: pid(fariq) });
    expect((await view(aina, billId)).payer).toEqual({ participantId: pid(fariq), name: 'Fariq', isYou: false, payDetails: '', qrVersion: null });
    expect((await refusal(billFor(t.db, fariq, eventId, { payerParticipantId: pid(mei) }))).kind).toBe('forbidden');
    // Naming yourself is what happens anyway.
    const own = await billFor(t.db, mei, eventId, { payerParticipantId: pid(mei) });
    expect((await view(mei, own)).payer.isYou).toBe(true);
    // The organiser can only name someone who has joined the event.
    expect((await refusal(billFor(t.db, aina, eventId, { payerParticipantId: 'nobody' }))).kind).toBe('not_found');
  });

  it('outsiders and invited-but-not-joined people get not_found', async () => {
    const { eventId } = await freshEvent();
    const invitee = await addUser(t.db, 'Nadia');
    await t.db.insert(participants).values({ id: newId(), eventId, email: invitee.email, userId: invitee.id, role: 'guest' });
    const billId = await billFor(t.db, aina, eventId);
    for (const outsider of [sam, invitee]) {
      expect((await refusal(billFor(t.db, outsider, eventId))).kind).toBe('not_found');
      expect((await refusal(getBillForUser(t.db, outsider, billId))).kind).toBe('not_found');
      expect((await refusal(getBillPhoto(t.db, outsider, billId))).kind).toBe('not_found');
      expect((await refusal(enterMeal(t.db, outsider, billId, '10'))).kind).toBe('not_found');
    }
    expect((await refusal(getBillForUser(t.db, aina, 'no-such-bill'))).kind).toBe('not_found');
    expect((await refusal(enterMeal(t.db, aina, 'no-such-bill', '10'))).kind).toBe('not_found');
  });

  it.each([
    [{ description: '   ' }, 'Say what the bill was for.'],
    [{ description: 'x'.repeat(81) }, 'Keep it to 80 characters or fewer.'],
    [{ total: 'lots' }, 'Enter the total, like 275.50.'],
    [{ total: '0.00' }, 'Enter the total, like 275.50.'],
    [{ total: '12.505' }, 'Enter the total, like 275.50.'],
    [{ total: '100000' }, "That's more than RM 99,999.99."],
  ])("checks the bill's details: %j", async (input, message) => {
    const { eventId } = await freshEvent();
    expect(await refusal(billFor(t.db, fariq, eventId, input))).toMatchObject({ kind: 'validation', message });
    expect(await rows(bills, eq(bills.eventId, eventId))).toBe(0);
  });

  it('keeps a real photo and refuses a file that only pretends to be one', async () => {
    const { eventId } = await freshEvent();
    const billId = await billFor(t.db, fariq, eventId, { photo: jpeg });
    const [stored] = await t.db.select().from(billPhotos).where(eq(billPhotos.billId, billId));
    expect(stored).toMatchObject({ contentType: 'image/jpeg', sizeBytes: jpeg.length });
    expect(Buffer.from(jpeg).equals(stored.data)).toBe(true);
    expect((await view(mei, billId)).hasPhoto).toBe(true);
    const served = await getBillPhoto(t.db, mei, billId);
    expect(served?.contentType).toBe('image/jpeg');
    expect(Buffer.from(jpeg).equals(served!.data)).toBe(true);

    const html = new TextEncoder().encode('<!doctype html><script>alert(1)</script>');
    const huge = new Uint8Array(1_572_865);
    huge.set([0xff, 0xd8, 0xff]);
    for (const fake of [html, huge]) {
      expect(await refusal(billFor(t.db, fariq, eventId, { photo: fake }))).toMatchObject({
        kind: 'validation', message: "That photo can't be used. Try another.", fields: { photo: "That photo can't be used. Try another." },
      });
    }
    expect(await rows(bills, eq(bills.eventId, eventId))).toBe(1);
  });

  it('replaces or removes the photo while the bill is open', async () => {
    const { eventId } = await freshEvent();
    const billId = await billFor(t.db, fariq, eventId);
    expect((await view(fariq, billId)).hasPhoto).toBe(false);
    expect(await getBillPhoto(t.db, fariq, billId)).toBeNull();
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    await updateBill(t.db, fariq, billId, { photo: png });
    expect((await getBillPhoto(t.db, fariq, billId))?.contentType).toBe('image/png');
    await updateBill(t.db, aina, billId, { photo: jpeg });
    expect((await getBillPhoto(t.db, fariq, billId))?.contentType).toBe('image/jpeg');
    await updateBill(t.db, fariq, billId, { removePhoto: true });
    expect((await view(fariq, billId)).hasPhoto).toBe(false);
  });

  it('stops at 50 bills', async () => {
    const { eventId } = await freshEvent();
    for (let i = 0; i < 50; i++) await billFor(t.db, fariq, eventId);
    expect(await refusal(billFor(t.db, mei, eventId))).toMatchObject({ kind: 'limit', message: 'An event can have 50 bills at most.' });
  });

  it('lets only one of two bills added at the same moment take the last place', async () => {
    const { eventId } = await freshEvent();
    for (let i = 0; i < 49; i++) await billFor(t.db, fariq, eventId);
    const results = await Promise.allSettled([billFor(t.db, fariq, eventId), billFor(t.db, mei, eventId)]);
    expect(results.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await rows(bills, eq(bills.eventId, eventId))).toBe(50);
  });
});

describe('meals', () => {
  it("a member's meal waits; the payer's and the organiser's are approved at once", async () => {
    const { eventId } = await freshEvent();
    const billId = await billFor(t.db, fariq, eventId);
    await enterMeal(t.db, mei, billId, '40');
    await enterMeal(t.db, fariq, billId, 'RM 50.00');
    await enterMeal(t.db, aina, billId, '60');
    const v = await view(mei, billId);
    expect(['Mei', 'Fariq', 'Aina'].map(name => [person(v, name).status, person(v, name).mealSen])).toEqual([
      ['waiting', 4000], ['approved', 5000], ['approved', 6000],
    ]);
    expect(v.you).toMatchObject({ name: 'Mei', isYou: true, isPayer: false, status: 'waiting' });
    expect(person(v, 'Jun Hao')).toMatchObject({ status: 'not_entered', mealSen: null, note: null, share: null });
  });

  it('changing an approved meal sends it back to waiting, and clearing it empties it', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await billFor(t.db, fariq, eventId);
    await enterMeal(t.db, mei, billId, '40');
    await approveMeal(t.db, fariq, billId, member(pid(mei)), 4000);
    expect(person(await view(mei, billId), 'Mei').status).toBe('approved');
    // Saving the same amount again changes nothing, so it keeps its approval.
    await enterMeal(t.db, mei, billId, '40.00');
    expect(person(await view(mei, billId), 'Mei').status).toBe('approved');
    await enterMeal(t.db, mei, billId, '45');
    expect(person(await view(mei, billId), 'Mei')).toMatchObject({ status: 'waiting', mealSen: 4500 });
    await clearMeal(t.db, mei, billId);
    expect(person(await view(mei, billId), 'Mei')).toMatchObject({ status: 'not_entered', mealSen: null });
    await clearMeal(t.db, mei, billId);
  });

  // Quick wins: most people had more than one thing, so a meal box adds up. All three ways a meal is typed take a sum.
  it('adds up a meal typed as a sum, whoever types it, and still refuses a sum larger than the bill', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await billFor(t.db, fariq, eventId);
    await enterMeal(t.db, mei, billId, '18.90 + 6.50 + 3');
    await enterMealFor(t.db, fariq, billId, pid(junHao), '12+8.40');
    await addGuest(t.db, fariq, billId, 'Uncle Tan', 'RM 20 + RM 5.50 +');
    const v = await view(mei, billId);
    expect(person(v, 'Mei').mealSen).toBe(2840);
    expect(person(v, 'Jun Hao').mealSen).toBe(2040);
    expect(person(v, 'Uncle Tan').mealSen).toBe(2550);
    expect(await refusal(enterMeal(t.db, mei, billId, '200 + 75.51'))).toMatchObject({ kind: 'validation', message: "That's more than the whole bill." });
    expect(await refusal(enterMeal(t.db, mei, billId, '18.90 + chips'))).toMatchObject({ kind: 'validation', message: 'Enter an amount, like 12.50.' });
  });

  it('refuses a meal larger than the bill, and meals on an equal split', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await billFor(t.db, fariq, eventId);
    expect(await refusal(enterMeal(t.db, mei, billId, '275.51'))).toMatchObject({ kind: 'validation', message: "That's more than the whole bill." });
    expect(await refusal(enterMeal(t.db, mei, billId, 'forty'))).toMatchObject({ kind: 'validation', message: 'Enter an amount, like 12.50.' });
    expect(await refusal(enterMeal(t.db, mei, billId, '12.505'))).toMatchObject({ kind: 'validation', message: 'Enter an amount, like 12.50.' });
    expect(await refusal(enterMealFor(t.db, fariq, billId, pid(mei), '300'))).toMatchObject({ kind: 'validation', message: "That's more than the whole bill." });
    // The whole bill, and nothing at all, are both allowed.
    await enterMeal(t.db, mei, billId, '275.50');
    await enterMeal(t.db, junHao, billId, '0');
    const equal = await billFor(t.db, fariq, eventId, { splitMode: 'equal' });
    expect(await refusal(enterMeal(t.db, mei, equal, '10'))).toMatchObject({ kind: 'conflict', message: 'This bill is split equally.' });
    expect(await refusal(clearMeal(t.db, mei, equal))).toMatchObject({ kind: 'conflict', message: 'This bill is split equally.' });
  });

  it('approving a meal that changed meanwhile is refused', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await billFor(t.db, aina, eventId);
    await enterMeal(t.db, fariq, billId, '50');
    await enterMeal(t.db, fariq, billId, '55');
    const stale = 'Fariq changed this meal. Check it again.';
    expect(await refusal(approveMeal(t.db, aina, billId, member(pid(fariq)), 5000))).toMatchObject({ kind: 'conflict', message: stale });
    expect(await refusal(sendBack(t.db, aina, billId, member(pid(fariq)), 5000, ''))).toMatchObject({ kind: 'conflict', message: stale });
    expect(person(await view(aina, billId), 'Fariq')).toMatchObject({ status: 'waiting', mealSen: 5500 });
    await approveMeal(t.db, aina, billId, member(pid(fariq)), 5500);
    expect(person(await view(aina, billId), 'Fariq').status).toBe('approved');
    // Approving it twice is refused too: it isn't waiting any more.
    expect(await refusal(approveMeal(t.db, aina, billId, member(pid(fariq)), 5500))).toMatchObject({ kind: 'conflict', message: stale });
  });

  // Review F3 and suggestion 9: one tap for each person was a lot of taps for a table of ten.
  describe('approving everyone waiting at once', () => {
    it('approves each meal as the approver saw it, a guest too, and says how many', async () => {
      const { eventId, pid } = await freshEvent();
      const billId = await billFor(t.db, aina, eventId);
      await enterMeal(t.db, fariq, billId, '50');
      await enterMeal(t.db, junHao, billId, '30');
      await addGuest(t.db, aina, billId, 'Uncle Tan', '25');
      const tan = person(await view(aina, billId), 'Uncle Tan');
      const seen = [
        { personKey: member(pid(fariq)), mealSen: 5000 }, { personKey: member(pid(junHao)), mealSen: 3000 }, { personKey: tan.key, mealSen: 2500 },
      ];
      expect(await approveAll(t.db, aina, billId, seen)).toBe(3);
      const after = await view(aina, billId);
      expect(['Fariq', 'Jun Hao', 'Uncle Tan'].map(name => person(after, name).status)).toEqual(['approved', 'approved', 'approved']);
    });

    it('refuses the whole round when one meal changed since it was seen, approving nobody', async () => {
      const { eventId, pid } = await freshEvent();
      const billId = await billFor(t.db, aina, eventId);
      await enterMeal(t.db, fariq, billId, '50');
      await enterMeal(t.db, junHao, billId, '30');
      await enterMeal(t.db, junHao, billId, '35');
      const seen = [{ personKey: member(pid(fariq)), mealSen: 5000 }, { personKey: member(pid(junHao)), mealSen: 3000 }];
      expect(await refusal(approveAll(t.db, aina, billId, seen))).toMatchObject({ kind: 'conflict', message: 'Jun Hao changed this meal. Check it again.' });
      const after = await view(aina, billId);
      expect([person(after, 'Fariq').status, person(after, 'Jun Hao').status]).toEqual(['waiting', 'waiting']);
    });

    it('leaves alone a meal that arrived after the page was shown, and counts a person named twice once', async () => {
      const { eventId, pid } = await freshEvent();
      const billId = await billFor(t.db, aina, eventId);
      await enterMeal(t.db, fariq, billId, '50');
      const seen = [{ personKey: member(pid(fariq)), mealSen: 5000 }, { personKey: member(pid(fariq)), mealSen: 5000 }];
      await enterMeal(t.db, junHao, billId, '30');
      expect(await approveAll(t.db, aina, billId, seen)).toBe(1);
      const after = await view(aina, billId);
      expect([person(after, 'Fariq').status, person(after, 'Jun Hao').status]).toEqual(['approved', 'waiting']);
      expect(await approveAll(t.db, aina, billId, [])).toBe(0);
    });

    it('is for the payer and the organiser, on an open bill split by meal', async () => {
      const { eventId, pid } = await freshEvent();
      const billId = await billFor(t.db, aina, eventId);
      await enterMeal(t.db, fariq, billId, '50');
      const seen = [{ personKey: member(pid(fariq)), mealSen: 5000 }];
      expect((await refusal(approveAll(t.db, junHao, billId, seen))).kind).toBe('forbidden');
      expect((await refusal(approveAll(t.db, sam, billId, seen))).kind).toBe('not_found');
      const equal = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '30' });
      expect((await refusal(approveAll(t.db, aina, equal, seen))).message).toBe('This bill is split equally.');
      // Closed, nothing is waiting any more.
      await approveMeal(t.db, aina, billId, member(pid(fariq)), 5000);
      for (const other of [aina, junHao, mei]) await markNotOnBill(t.db, aina, billId, member(pid(other)));
      await closeBill(t.db, aina, billId);
      expect((await refusal(approveAll(t.db, aina, billId, seen))).message).toBe('This bill is closed.');
    });
  });

  it('only the payer or the organiser approves, sends back, enters for others and adds guests', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await billFor(t.db, fariq, eventId);
    await enterMeal(t.db, junHao, billId, '50');
    const key = member(pid(junHao));
    const attempts: (() => Promise<unknown>)[] = [
      () => approveMeal(t.db, mei, billId, key, 5000),
      () => sendBack(t.db, mei, billId, key, 5000, 'no'),
      () => enterMealFor(t.db, mei, billId, pid(junHao), '40'),
      () => addGuest(t.db, mei, billId, 'Uncle Lim', '30'),
      () => markNotOnBill(t.db, mei, billId, key),
      () => putBack(t.db, mei, billId, key),
      () => updateBill(t.db, mei, billId, { description: 'Mine now' }),
      () => deleteBill(t.db, mei, billId),
    ];
    for (const attempt of attempts) expect((await refusal(attempt())).kind).toBe('forbidden');
    expect(person(await view(mei, billId), 'Jun Hao').status).toBe('waiting');

    // The organiser can step in on someone else's bill, and the payer enters for others.
    await approveMeal(t.db, aina, billId, key, 5000);
    await enterMealFor(t.db, fariq, billId, pid(mei), '40');
    const v = await view(mei, billId);
    expect([person(v, 'Jun Hao').status, person(v, 'Mei').status, person(v, 'Mei').mealSen]).toEqual(['approved', 'approved', 4000]);
    expect(v.canManage).toBe(false);
  });

  it('sending back keeps a note', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await billFor(t.db, fariq, eventId);
    await enterMeal(t.db, junHao, billId, '50');
    await enterMeal(t.db, mei, billId, '40');
    const key = member(pid(junHao));
    expect(await refusal(sendBack(t.db, fariq, billId, key, 5000, 'x'.repeat(121)))).toMatchObject({
      kind: 'validation', message: 'Keep the note to 120 characters or fewer.',
    });
    await sendBack(t.db, fariq, billId, key, 5000, '  you also had the drink ');
    await sendBack(t.db, fariq, billId, member(pid(mei)), 4000, '   ');
    let v = await view(junHao, billId);
    expect(person(v, 'Jun Hao')).toMatchObject({ status: 'sent_back', note: 'you also had the drink', mealSen: 5000 });
    expect(person(v, 'Mei')).toMatchObject({ status: 'sent_back', note: null });
    // A sent-back meal no longer counts as waiting.
    expect(v.waitingSen).toBe(0);
    await enterMeal(t.db, junHao, billId, '58');
    v = await view(junHao, billId);
    expect(person(v, 'Jun Hao')).toMatchObject({ status: 'waiting', note: null, mealSen: 5800 });
  });

  it('people not on Kabooom wait for approval, and there are at most 10', async () => {
    const { eventId } = await freshEvent();
    const billId = await billFor(t.db, fariq, eventId);
    expect(await refusal(addGuest(t.db, fariq, billId, '  ', '30'))).toMatchObject({ kind: 'validation', message: 'Enter their name.' });
    expect(await refusal(addGuest(t.db, fariq, billId, 'x'.repeat(51), '30'))).toMatchObject({ kind: 'validation', message: 'Keep it to 50 characters or fewer.' });
    expect(await refusal(addGuest(t.db, fariq, billId, 'Uncle Lim', '300'))).toMatchObject({ kind: 'validation', message: "That's more than the whole bill." });
    await addGuest(t.db, fariq, billId, ' Uncle Lim ', '30');
    expect(person(await view(mei, billId), 'Uncle Lim')).toMatchObject({ status: 'waiting', mealSen: 3000, isGuest: true, isYou: false, isPayer: false });
    for (let i = 2; i <= 10; i++) await addGuest(t.db, aina, billId, `Guest ${i}`, '1');
    expect(await refusal(addGuest(t.db, fariq, billId, 'Guest 11', '1'))).toMatchObject({
      kind: 'limit', message: 'A bill can have 10 people not on Kabooom at most.',
    });
  });

  // Splitting equally asks nobody what they ate, so it can't ask it of someone not on Kabooom either.
  it('someone not on Kabooom joins an equal split by name alone, and shares it', async () => {
    const { eventId } = await eventWithMembers(t.db, aina, []);
    const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '100' });
    await addGuest(t.db, aina, billId, 'Wei Jie', '');
    expect(person(await view(aina, billId), 'Wei Jie')).toMatchObject({ status: 'not_entered', mealSen: null });
    await closeBill(t.db, aina, billId);
    expect(person(await view(aina, billId), 'Wei Jie').share).toEqual({ amountSen: 5000, paymentStatus: 'owed' });
  });

  it('someone not on Kabooom with no meal can be given one when the bill turns to by meal, and then it closes', async () => {
    const { eventId } = await eventWithMembers(t.db, aina, []);
    const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '100' });
    await addGuest(t.db, aina, billId, 'Wei Jie', '');
    const { key } = person(await view(aina, billId), 'Wei Jie');
    expect(await refusal(enterGuestMeal(t.db, aina, billId, key, '40'))).toMatchObject({ kind: 'conflict', message: 'This bill is split equally.' });
    await updateBill(t.db, aina, billId, { splitMode: 'by_meal' });
    expect(await refusal(enterGuestMeal(t.db, aina, billId, key, '101'))).toMatchObject({ kind: 'validation', message: "That's more than the whole bill." });
    await enterGuestMeal(t.db, aina, billId, key, '30 + 10');
    // As if they had been added with it: it waits for one look before the bill closes.
    expect(person(await view(aina, billId), 'Wei Jie')).toMatchObject({ status: 'waiting', mealSen: 4000 });
    await approveMeal(t.db, aina, billId, key, 4000);
    await enterMeal(t.db, aina, billId, '60');
    await closeBill(t.db, aina, billId);
    expect(person(await view(aina, billId), 'Wei Jie').share).toEqual({ amountSen: 4000, paymentStatus: 'owed' });
  });

  it('only the payer or the organiser enters a meal for someone not on Kabooom, and only for one on this bill', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await billFor(t.db, fariq, eventId);
    await addGuest(t.db, fariq, billId, 'Uncle Lim', '30');
    const { key } = person(await view(fariq, billId), 'Uncle Lim');
    expect((await refusal(enterGuestMeal(t.db, mei, billId, key, '20'))).kind).toBe('forbidden');
    expect((await refusal(enterGuestMeal(t.db, sam, billId, key, '20'))).kind).toBe('not_found');
    // A member's meal has its own way in, and its own rules.
    expect((await refusal(enterGuestMeal(t.db, fariq, billId, member(pid(mei)), '20'))).kind).toBe('not_found');
    expect((await refusal(enterGuestMeal(t.db, fariq, await billFor(t.db, fariq, eventId), key, '20'))).kind).toBe('not_found');
    await markNotOnBill(t.db, fariq, billId, key);
    expect(await refusal(enterGuestMeal(t.db, fariq, billId, key, '20'))).toMatchObject({ kind: 'conflict', message: 'Uncle Lim is marked as not on this bill. Put them back first.' });
  });

  it('nobody enters a meal for anyone on a bill split equally', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await billFor(t.db, fariq, eventId, { splitMode: 'equal' });
    expect(await refusal(enterMealFor(t.db, fariq, billId, pid(mei), '40'))).toMatchObject({ kind: 'conflict', message: 'This bill is split equally.' });
    expect(person(await view(fariq, billId), 'Mei')).toMatchObject({ status: 'not_entered', mealSen: null });
  });

  it('someone not on Kabooom starts waiting, and must be approved before the bill closes', async () => {
    const { eventId } = await eventWithMembers(t.db, aina, []);
    const billId = await billFor(t.db, aina, eventId, { total: '100' });
    await enterMeal(t.db, aina, billId, '60');
    await addGuest(t.db, aina, billId, 'Wei Jie', '40');
    const guest = (await getBillForUser(t.db, aina, billId)).people.find(p => p.name === 'Wei Jie')!;
    expect(guest.status).toBe('waiting');
    expect(await refusal(closeBill(t.db, aina, billId))).toMatchObject({ kind: 'conflict', message: '1 person still needs approving or marking as not on this bill.' });
    await approveMeal(t.db, aina, billId, guest.key, 4000);
    await markNotOnBill(t.db, aina, billId, guest.key);
    await putBack(t.db, aina, billId, guest.key);
    expect((await getBillForUser(t.db, aina, billId)).people.find(p => p.name === 'Wei Jie')!.status).toBe('waiting');
  });

  it('anyone can be marked not on the bill and put back, the payer included', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await billFor(t.db, fariq, eventId);
    await enterMeal(t.db, mei, billId, '40');
    await approveMeal(t.db, fariq, billId, member(pid(mei)), 4000);
    await addGuest(t.db, fariq, billId, 'Uncle Lim', '30');
    const guestKey = person(await view(fariq, billId), 'Uncle Lim').key;
    const keys = [member(pid(fariq)), member(pid(mei)), guestKey];
    for (const key of keys) await markNotOnBill(t.db, fariq, billId, key);
    await markNotOnBill(t.db, fariq, billId, guestKey);
    let v = await view(fariq, billId);
    expect(['Fariq', 'Mei', 'Uncle Lim'].map(name => person(v, name).status)).toEqual(['not_on_bill', 'not_on_bill', 'not_on_bill']);
    expect(person(v, 'Mei').mealSen).toBeNull();
    // Someone marked off can't enter a meal until they're put back.
    expect(await refusal(enterMeal(t.db, mei, billId, '40'))).toMatchObject({ kind: 'conflict', message: "You're marked as not on this bill." });
    expect(await refusal(enterMealFor(t.db, aina, billId, pid(mei), '40'))).toMatchObject({
      kind: 'conflict', message: 'Mei is marked as not on this bill. Put them back first.',
    });

    for (const key of keys) await putBack(t.db, aina, billId, key);
    v = await view(fariq, billId);
    // Someone not on Kabooom comes back waiting for approval, with the meal they had.
    expect(['Fariq', 'Mei', 'Uncle Lim'].map(name => person(v, name).status)).toEqual(['not_entered', 'not_entered', 'waiting']);
    expect(person(v, 'Uncle Lim').mealSen).toBe(3000);

    for (const key of ['member:nobody', 'guest:nobody', 'nonsense', member(pid(mei)).replace('member', 'guest')]) {
      expect((await refusal(markNotOnBill(t.db, fariq, billId, key))).kind).toBe('not_found');
    }
    const other = await freshEvent();
    expect((await refusal(markNotOnBill(t.db, fariq, billId, member(other.pid(mei))))).kind).toBe('not_found');
  });

  it("the total can't drop below a meal", async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await billFor(t.db, aina, eventId);
    await enterMeal(t.db, fariq, billId, '50');
    expect(await refusal(updateBill(t.db, aina, billId, { total: '49.99' }))).toMatchObject({
      kind: 'validation', message: "Fariq's meal (RM 50.00) is more than that. Send it back first.",
    });
    await updateBill(t.db, aina, billId, { total: '50' });
    expect((await view(aina, billId)).totalSen).toBe(5000);
    await sendBack(t.db, aina, billId, member(pid(fariq)), 5000, '');
    await updateBill(t.db, aina, billId, { total: '40' });
    expect((await view(aina, billId)).totalSen).toBe(4000);
  });

  it('changing the payer or the split keeps every entry', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await billFor(t.db, aina, eventId);
    await enterMeal(t.db, fariq, billId, '50');
    await enterMeal(t.db, mei, billId, '40');
    await approveMeal(t.db, aina, billId, member(pid(mei)), 4000);
    await markNotOnBill(t.db, aina, billId, member(pid(junHao)));
    await addGuest(t.db, aina, billId, 'Uncle Lim', '30');
    const entries = (v: BillView) => v.people.map(p => [p.name, p.status, p.mealSen, p.isPayer]);
    const before = entries(await view(aina, billId));

    await updateBill(t.db, aina, billId, { payerParticipantId: pid(fariq) });
    await updateBill(t.db, fariq, billId, { splitMode: 'equal', description: 'Haidilao, SS15' });
    await updateBill(t.db, fariq, billId, { splitMode: 'by_meal' });
    const after = await view(aina, billId);
    expect(after).toMatchObject({ description: 'Haidilao, SS15', splitMode: 'by_meal', payer: { participantId: pid(fariq), name: 'Fariq' } });
    expect(entries(after).map(([name, status, meal]) => [name, status, meal])).toEqual(before.map(([name, status, meal]) => [name, status, meal]));
    expect(person(after, 'Fariq').isPayer).toBe(true);
    // The new payer approves from now on.
    await approveMeal(t.db, fariq, billId, member(pid(fariq)), 5000);
    expect(person(await view(aina, billId), 'Fariq').status).toBe('approved');
    expect((await refusal(updateBill(t.db, aina, billId, { payerParticipantId: 'nobody' }))).kind).toBe('not_found');
  });

  it('deleting an open bill removes it and its photo', async () => {
    const { eventId } = await freshEvent();
    const billId = await billFor(t.db, fariq, eventId, { photo: jpeg });
    await enterMeal(t.db, mei, billId, '40');
    expect(await deleteBill(t.db, fariq, billId)).toEqual({ eventId });
    expect(await rows(bills, eq(bills.id, billId))).toBe(0);
    expect(await rows(billPhotos, eq(billPhotos.billId, billId))).toBe(0);
    expect(await rows(billPeople, eq(billPeople.billId, billId))).toBe(0);

    const closed = await billFor(t.db, fariq, eventId);
    await t.db.update(bills).set({ status: 'closed', closedAt: new Date() }).where(eq(bills.id, closed));
    const shut = { kind: 'conflict', message: 'This bill is closed.' };
    expect(await refusal(deleteBill(t.db, aina, closed))).toMatchObject(shut);
    expect(await refusal(enterMeal(t.db, mei, closed, '10'))).toMatchObject(shut);
    expect(await refusal(updateBill(t.db, fariq, closed, { description: 'Later' }))).toMatchObject(shut);
    expect(await refusal(addGuest(t.db, fariq, closed, 'Uncle Lim', '30'))).toMatchObject(shut);
  });
});

describe('the bill view', () => {
  it('lists people in bill order with the pool from the design', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await billFor(t.db, aina, eventId);
    // Entered out of order on purpose: the list follows the bill order, not who entered first.
    await enterMeal(t.db, mei, billId, '40');
    await enterMeal(t.db, junHao, billId, '50');
    await addGuest(t.db, aina, billId, 'Uncle Lim', '30');
    await approveMeal(t.db, aina, billId, person(await view(aina, billId), 'Uncle Lim').key, 3000);
    await enterMeal(t.db, fariq, billId, '50');
    await enterMeal(t.db, aina, billId, '60');
    expect((await view(aina, billId)).waitingSen).toBe(14000);
    for (const [who, sen] of [[mei, 4000], [junHao, 5000], [fariq, 5000]] as const) {
      await approveMeal(t.db, aina, billId, member(pid(who)), sen);
    }
    const v = await view(fariq, billId);
    expect(v.people.map(p => [p.name, p.status, p.mealSen])).toEqual([
      ['Aina', 'approved', 6000], ['Fariq', 'approved', 5000], ['Jun Hao', 'approved', 5000], ['Mei', 'approved', 4000], ['Uncle Lim', 'approved', 3000],
    ]);
    expect(v).toMatchObject({
      eventId, eventTitle: 'Steamboat Night', description: 'Haidilao SS15', totalSen: 27550, splitMode: 'by_meal', status: 'open',
      hasPhoto: false, approvedSen: 23000, waitingSen: 0, poolLeftSen: 4550, closeBlocker: null, peopleLeft: 0,
      canManage: false, canReopen: false,
    });
    expect(v.you).toMatchObject({ name: 'Fariq', key: member(pid(fariq)), isYou: true, isPayer: false });
    expect(person(v, 'Aina').isPayer).toBe(true);
    expect(v.payer).toEqual({ participantId: pid(aina), name: 'Aina', isYou: false, payDetails: '', qrVersion: null });
    expect(v.members).toEqual([
      { participantId: pid(aina), name: 'Aina' }, { participantId: pid(fariq), name: 'Fariq' },
      { participantId: pid(junHao), name: 'Jun Hao' }, { participantId: pid(mei), name: 'Mei' },
    ]);
    expect((await view(aina, billId)).canManage).toBe(true);
  });

  it('the pool can run over the bill', async () => {
    const { eventId } = await freshEvent();
    const billId = await billFor(t.db, aina, eventId, { total: '100' });
    await enterMeal(t.db, aina, billId, '60');
    await addGuest(t.db, aina, billId, 'Uncle Lim', '45');
    await approveMeal(t.db, aina, billId, person(await view(aina, billId), 'Uncle Lim').key, 4500);
    expect(await view(aina, billId)).toMatchObject({ approvedSen: 10500, poolLeftSen: -500 });
  });

  it('someone who joins later shows up on an open bill as not entered', async () => {
    const { eventId } = await freshEvent();
    const billId = await billFor(t.db, aina, eventId);
    const late = await addUser(t.db, 'Wei Ling');
    await t.db.insert(participants).values({
      id: newId(), eventId, email: late.email, userId: late.id, role: 'guest', answer: 'going', invitedAt: new Date(Date.now() + 60_000),
    });
    const v = await view(late, billId);
    expect(v.people.at(-1)).toMatchObject({ name: 'Wei Ling', status: 'not_entered', isYou: true });
  });

  it('the view says what blocks closing', async () => {
    const { eventId, pid } = await freshEvent();
    const billId = await billFor(t.db, aina, eventId);
    await enterMeal(t.db, aina, billId, '60');
    await enterMeal(t.db, fariq, billId, '50');
    await approveMeal(t.db, aina, billId, member(pid(fariq)), 5000);
    expect(await view(aina, billId)).toMatchObject({ closeBlocker: 'people_left', peopleLeft: 2 });
    await markNotOnBill(t.db, aina, billId, member(pid(junHao)));
    await enterMeal(t.db, mei, billId, '40');
    expect(await view(aina, billId)).toMatchObject({ closeBlocker: 'people_left', peopleLeft: 1, waitingSen: 4000 });
    await approveMeal(t.db, aina, billId, member(pid(mei)), 4000);
    expect(await view(aina, billId)).toMatchObject({ closeBlocker: null, peopleLeft: 0 });

    const zeros = await billFor(t.db, aina, eventId);
    for (const who of [aina, fariq, junHao, mei]) await enterMealFor(t.db, aina, zeros, pid(who), '0');
    expect(await view(aina, zeros)).toMatchObject({ closeBlocker: 'nothing_entered', peopleLeft: 0 });

    const equal = await billFor(t.db, aina, eventId, { splitMode: 'equal' });
    expect(await view(aina, equal)).toMatchObject({ closeBlocker: null, peopleLeft: 0 });
    for (const who of [aina, fariq, junHao, mei]) await markNotOnBill(t.db, aina, equal, member(pid(who)));
    expect((await view(aina, equal)).closeBlocker).toBe('nobody_on_bill');
  });
});
