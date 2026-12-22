import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, asc, count, eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers, participantOf } from './helpers/people';
import { refusal } from './helpers/rules';
import { listActivity } from '../../src/lib/activity';
import { closeBill } from '../../src/lib/bills/settle';
import { getBillForUser } from '../../src/lib/bills/read';
import { addItems, readItemsFromReceipt, removeItem, setClaims, stopSplittingByItem, updateItem } from '../../src/lib/bills/items';
import { MAX_READINGS, countReading } from '../../src/lib/receipts/limit';
import type { ItemsReading, ReceiptReader } from '../../src/lib/receipts/reader';
import { mealsFromItems } from '../../src/lib/bills/item-split';
import { addGuest, approveMeal, clearMeal, enterGuestMeal, enterMeal, enterMealFor, markNotOnBill, putBack, sendBack, updateBill } from '../../src/lib/bills/write';
import { billItemClaims, billItems, billPeople, bills } from '../../src/lib/db/schema';
import { deleteAccount } from '../../src/lib/account-deletion';
import { setAnswer } from '../../src/lib/events';
import { leaveEvent, removeMember } from '../../src/lib/membership';
import type { SessionUser } from '../../src/lib/session';

/** Splitting a bill by item (Spec §3): items, ticks, and the meals that come out of them. */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const member = (participantId: string) => `member:${participantId}`;
const now = new Date('2026-11-15T04:00:00Z');

/** Aina organises and pays; Fariq, Jun Hao and Mei are in, in that order. A bill of RM 275.50, split by meal, with no items yet. */
async function table() {
  const [aina, fariq, junHao, mei, sam] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Jun Hao'), await addUser(t.db, 'Mei'), await addUser(t.db, 'Sam')];
  const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, junHao, mei]);
  const billId = await billFor(t.db, aina, eventId);
  return { aina, fariq, junHao, mei, sam, eventId, pid, billId, key: (who: SessionUser) => member(pid(who)) };
}
type Table = Awaited<ReturnType<typeof table>>;

/** The bill's items, in order, as [name, amount]. */
const itemRows = (billId: string) => t.db.select().from(billItems).where(eq(billItems.billId, billId)).orderBy(asc(billItems.position));
const listed = async (billId: string) => (await itemRows(billId)).map(item => [item.name, item.amountMinor]);
const idOf = async (billId: string, name: string) => (await itemRows(billId)).find(item => item.name === name)!.id;
/** What a person's entry on the bill says. */
async function entry(billId: string, who: SessionUser) {
  const [row] = await t.db.select().from(billPeople).where(and(eq(billPeople.billId, billId), eq(billPeople.participantId, (await participantOf(t.db, (await t.db.select().from(bills).where(eq(bills.id, billId)))[0].eventId, who)).id)));
  return row ? { meal: row.mealSen, status: row.status, note: row.note } : null;
}
const ticks = async (billId: string) => (await t.db.select({ n: count() }).from(billItemClaims).innerJoin(billItems, eq(billItems.id, billItemClaims.itemId)).where(eq(billItems.billId, billId)))[0].n;

/** A pot and a few dishes: Tom yum 30.00 (shared), Fried rice 18.50, Teh tarik 5.00, Satay 25.00. Items add up to RM 78.50. */
async function withItems(p: Table) {
  await addItems(t.db, p.aina, p.billId, 'Tom yum 30.00\nFried rice 18.50\nTeh tarik 5.00\nSatay 25.00');
  return { tomYum: await idOf(p.billId, 'Tom yum'), rice: await idOf(p.billId, 'Fried rice'), tea: await idOf(p.billId, 'Teh tarik'), satay: await idOf(p.billId, 'Satay') };
}

describe('listing the items', () => {
  it('lets the payer type them in, one to a line, keeping their order', async () => {
    const p = await table();
    expect(await addItems(t.db, p.aina, p.billId, '  Tom yum   38.00\n\nFried rice RM 18.50\nTeh tarik: 4')).toBe(3);
    expect(await listed(p.billId)).toEqual([['Tom yum', 3800], ['Fried rice', 1850], ['Teh tarik', 400]]);
    // More lines go after them.
    expect(await addItems(t.db, p.aina, p.billId, 'Satay 25.00')).toBe(1);
    expect((await listed(p.billId)).map(([name]) => name)).toEqual(['Tom yum', 'Fried rice', 'Teh tarik', 'Satay']);
  });

  it('is the payer\'s and the organiser\'s to do: another member is refused, and an outsider is told nothing exists', async () => {
    const p = await table();
    expect((await refusal(addItems(t.db, p.fariq, p.billId, 'Tom yum 38.00'))).kind).toBe('forbidden');
    expect((await refusal(addItems(t.db, p.sam, p.billId, 'Tom yum 38.00'))).kind).toBe('not_found');
    expect(await listed(p.billId)).toEqual([]);
    // A bill someone else paid is run by them and by the organiser.
    const fariqPaid = await billFor(t.db, p.fariq, p.eventId);
    await addItems(t.db, p.aina, fariqPaid, 'Rice 5.00');
    await addItems(t.db, p.fariq, fariqPaid, 'Tea 3.00');
    expect((await refusal(addItems(t.db, p.mei, fariqPaid, 'Tea 3.00'))).kind).toBe('forbidden');
  });

  it('names the first line it cannot read and saves none of them', async () => {
    const p = await table();
    expect(await refusal(addItems(t.db, p.aina, p.billId, 'Tom yum 38.00\nRoti canai\nRice 5.00')))
      .toMatchObject({ kind: 'validation', message: 'Line 2 ("Roti canai") needs a price at the end, like 12.50.' });
    expect(await refusal(addItems(t.db, p.aina, p.billId, '   \n'))).toMatchObject({ kind: 'validation', message: 'Type at least one item, like Tom yum 38.00.' });
    expect(await listed(p.billId)).toEqual([]);
  });

  it('refuses items that add up to more than the bill', async () => {
    const p = await table();
    await addItems(t.db, p.aina, p.billId, 'Banquet 270.00');
    expect(await refusal(addItems(t.db, p.aina, p.billId, 'Extra 6.00')))
      .toMatchObject({ kind: 'validation', message: "The items add up to RM 276.00, more than the bill's RM 275.50." });
    // Exactly the whole bill is allowed.
    await addItems(t.db, p.aina, p.billId, 'Extra 5.50');
    expect(await listed(p.billId)).toEqual([['Banquet', 27000], ['Extra', 550]]);
  });

  it('keeps to 60 items', async () => {
    const p = await table();
    await addItems(t.db, p.aina, p.billId, Array.from({ length: 60 }, (_, i) => `Item ${i + 1} 1.00`).join('\n'));
    expect(await refusal(addItems(t.db, p.aina, p.billId, 'One more 1.00'))).toMatchObject({ kind: 'limit', message: 'A bill can list 60 items at most.' });
    expect(await refusal(addItems(t.db, p.aina, (await billFor(t.db, p.aina, p.eventId)), Array.from({ length: 61 }, (_, i) => `Item ${i + 1} 1.00`).join('\n'))))
      .toMatchObject({ kind: 'limit' });
  });

  it('needs an open bill that is split by meal', async () => {
    const p = await table();
    const equal = await billFor(t.db, p.aina, p.eventId, { splitMode: 'equal' });
    expect(await refusal(addItems(t.db, p.aina, equal, 'Rice 5.00'))).toMatchObject({ kind: 'conflict', message: 'This bill is split equally.' });
    await enterMeal(t.db, p.aina, p.billId, '10.00');
    await enterMealFor(t.db, p.aina, p.billId, p.pid(p.fariq), '10.00');
    await enterMealFor(t.db, p.aina, p.billId, p.pid(p.junHao), '10.00');
    await enterMealFor(t.db, p.aina, p.billId, p.pid(p.mei), '10.00');
    await closeBill(t.db, p.aina, p.billId);
    expect(await refusal(addItems(t.db, p.aina, p.billId, 'Rice 5.00'))).toMatchObject({ kind: 'conflict', message: 'This bill is closed.' });
  });

  it('reads items in the bill\'s own currency', async () => {
    const p = await table();
    const francs = await billFor(t.db, p.aina, p.eventId, { currency: 'CHF', total: '120.00', ringgit: '588.55' });
    await addItems(t.db, p.aina, francs, 'Fondue CHF 54.50\nWine 18.00 CHF');
    expect(await listed(francs)).toEqual([['Fondue', 5450], ['Wine', 1800]]);
    expect(await refusal(addItems(t.db, p.aina, francs, 'Dessert 60.00'))).toMatchObject({ message: "The items add up to CHF 132.50, more than the bill's CHF 120.00." });
  });
});

describe('ticking what you had', () => {
  it('works a member\'s meal out from their ticks, and it waits for approval like a typed meal', async () => {
    const p = await table();
    const i = await withItems(p);
    await setClaims(t.db, p.fariq, p.billId, p.key(p.fariq), [i.rice, i.tea]);
    expect(await entry(p.billId, p.fariq)).toEqual({ meal: 2350, status: 'waiting', note: null });
    // The line is the one a typed meal writes.
    const lines = (await listActivity(t.db, p.fariq)).rows.filter(line => line.kind === 'meal_entered');
    expect(lines).toHaveLength(1);
    expect(lines[0].details.amountSen).toBe(2350);
  });

  it('divides a dish among those who had it, the spare sen going to whoever is first on the bill', async () => {
    const p = await table();
    await addItems(t.db, p.aina, p.billId, 'Pot 10.00');
    const pot = await idOf(p.billId, 'Pot');
    // Mei and Jun Hao tick first; Fariq, who is listed before them, ticks last.
    await setClaims(t.db, p.mei, p.billId, p.key(p.mei), [pot]);
    await setClaims(t.db, p.junHao, p.billId, p.key(p.junHao), [pot]);
    expect([(await entry(p.billId, p.mei))!.meal, (await entry(p.billId, p.junHao))!.meal]).toEqual([500, 500]);
    await setClaims(t.db, p.fariq, p.billId, p.key(p.fariq), [pot]);
    expect([(await entry(p.billId, p.fariq))!.meal, (await entry(p.billId, p.junHao))!.meal, (await entry(p.billId, p.mei))!.meal]).toEqual([334, 333, 333]);
  });

  it('approves the payer\'s and the organiser\'s own ticks at once', async () => {
    const p = await table();
    const i = await withItems(p);
    await setClaims(t.db, p.aina, p.billId, p.key(p.aina), [i.satay]);
    expect(await entry(p.billId, p.aina)).toEqual({ meal: 2500, status: 'approved', note: null });
    // An organiser who didn't pay: Aina organises, Fariq paid this one.
    const fariqPaid = await billFor(t.db, p.fariq, p.eventId);
    await addItems(t.db, p.fariq, fariqPaid, 'Rice 5.00');
    await setClaims(t.db, p.aina, fariqPaid, p.key(p.aina), [await idOf(fariqPaid, 'Rice')]);
    expect((await entry(fariqPaid, p.aina))!.status).toBe('approved');
    // Someone else's wait.
    await setClaims(t.db, p.mei, fariqPaid, p.key(p.mei), [await idOf(fariqPaid, 'Rice')]);
    expect((await entry(fariqPaid, p.mei))!.status).toBe('waiting');
  });

  it('lets the payer tick for a member, approved at once, and for someone not on Kabooom, who waits', async () => {
    const p = await table();
    const i = await withItems(p);
    await setClaims(t.db, p.aina, p.billId, p.key(p.junHao), [i.tomYum]);
    expect(await entry(p.billId, p.junHao)).toEqual({ meal: 3000, status: 'approved', note: null });
    // The line a payer's entry for someone writes, to that person.
    expect((await listActivity(t.db, p.junHao)).rows.some(line => line.kind === 'meal_entered_for')).toBe(true);

    await addGuest(t.db, p.aina, p.billId, 'Uncle Lim', '');
    const view = await getBillForUser(t.db, p.aina, p.billId);
    const guest = view.people.find(person => person.name === 'Uncle Lim')!;
    expect(guest).toMatchObject({ status: 'not_entered', mealSen: null });
    await setClaims(t.db, p.aina, p.billId, guest.key, [i.satay, i.tea]);
    const [row] = await t.db.select().from(billPeople).where(eq(billPeople.id, guest.key.replace('guest:', '')));
    expect({ meal: row.mealSen, status: row.status }).toEqual({ meal: 3000, status: 'waiting' });
  });

  it('refuses ticks for someone else from a member who runs nothing, and from outside', async () => {
    const p = await table();
    const i = await withItems(p);
    expect((await refusal(setClaims(t.db, p.fariq, p.billId, p.key(p.mei), [i.tea]))).kind).toBe('forbidden');
    // Someone outside the event is told nothing exists, whoever they try to tick for.
    expect((await refusal(setClaims(t.db, p.sam, p.billId, p.key(p.fariq), [i.tea]))).kind).toBe('not_found');
    expect(await ticks(p.billId)).toBe(0);
  });

  it('refuses someone who is not on the bill, and a stale item', async () => {
    const p = await table();
    const i = await withItems(p);
    // Maybe: not on the bill unless they already were (spec §6.2.4); the payer can't put them on by ticking.
    await setAnswer(t.db, p.mei, p.eventId, 'maybe', now);
    expect(await refusal(setClaims(t.db, p.aina, p.billId, p.key(p.mei), [i.tea]))).toMatchObject({ kind: 'conflict', message: "Mei isn't going, so isn't on this bill." });
    // Marked off: they can't tick until put back.
    await markNotOnBill(t.db, p.aina, p.billId, p.key(p.junHao));
    expect(await refusal(setClaims(t.db, p.junHao, p.billId, p.key(p.junHao), [i.tea]))).toMatchObject({ kind: 'conflict', message: "You're marked as not on this bill." });
    // An item that is gone, or that belongs to another bill.
    const other = await billFor(t.db, p.aina, p.eventId);
    await addItems(t.db, p.aina, other, 'Soup 9.00');
    expect(await refusal(setClaims(t.db, p.fariq, p.billId, p.key(p.fariq), [await idOf(other, 'Soup')])))
      .toMatchObject({ kind: 'conflict', message: "One of those items isn't on this bill any more. Check it again." });
    expect(await refusal(setClaims(t.db, p.fariq, p.billId, p.key(p.fariq), ['nope']))).toMatchObject({ kind: 'conflict' });
  });

  it('changes nothing, and writes nothing, when the same items are ticked again', async () => {
    const p = await table();
    const i = await withItems(p);
    await setClaims(t.db, p.fariq, p.billId, p.key(p.fariq), [i.tea, i.rice]);
    const before = (await listActivity(t.db, p.fariq)).rows.length;
    await setClaims(t.db, p.fariq, p.billId, p.key(p.fariq), [i.rice, i.tea, i.tea]);
    expect((await listActivity(t.db, p.fariq)).rows.length).toBe(before);
    expect(await ticks(p.billId)).toBe(2);
  });

  it('takes the entry back when everything is un-ticked, and gives the others their larger shares', async () => {
    const p = await table();
    const i = await withItems(p);
    await setClaims(t.db, p.fariq, p.billId, p.key(p.fariq), [i.tomYum]);
    await setClaims(t.db, p.mei, p.billId, p.key(p.mei), [i.tomYum]);
    expect((await entry(p.billId, p.mei))!.meal).toBe(1500);
    await setClaims(t.db, p.fariq, p.billId, p.key(p.fariq), []);
    expect(await entry(p.billId, p.fariq)).toBeNull();
    expect((await entry(p.billId, p.mei))!.meal).toBe(3000);
  });
});

describe("when someone else's tick moves your share", () => {
  /** Tom yum 30.00 shared by Fariq and Mei, Fariq approved at 15.00. */
  async function sharedPot() {
    const p = await table();
    const i = await withItems(p);
    await setClaims(t.db, p.fariq, p.billId, p.key(p.fariq), [i.tomYum]);
    await setClaims(t.db, p.mei, p.billId, p.key(p.mei), [i.tomYum]);
    await approveMeal(t.db, p.aina, p.billId, p.key(p.fariq), 1500);
    return { p, i };
  }

  it('changes your meal with it, and an approved one goes back to waiting', async () => {
    const { p, i } = await sharedPot();
    expect((await entry(p.billId, p.fariq))!.status).toBe('approved');
    await setClaims(t.db, p.junHao, p.billId, p.key(p.junHao), [i.tomYum]);
    expect(await entry(p.billId, p.fariq)).toEqual({ meal: 1000, status: 'waiting', note: null });
    expect((await entry(p.billId, p.mei))!.meal).toBe(1000);
  });

  it('makes an approval of the amount the payer saw fail, so nothing is approved unseen', async () => {
    const { p, i } = await sharedPot();
    await setClaims(t.db, p.junHao, p.billId, p.key(p.junHao), [i.tomYum]);
    expect((await refusal(approveMeal(t.db, p.aina, p.billId, p.key(p.fariq), 1500))).message).toBe('Fariq changed this meal. Check it again.');
    await approveMeal(t.db, p.aina, p.billId, p.key(p.fariq), 1000);
    expect((await entry(p.billId, p.fariq))!.status).toBe('approved');
  });

  it('leaves the payer\'s own meal approved, and a sent-back one sent back, with its new amount and its note', async () => {
    const { p, i } = await sharedPot();
    await setClaims(t.db, p.aina, p.billId, p.key(p.aina), [i.tomYum]);
    expect(await entry(p.billId, p.aina)).toEqual({ meal: 1000, status: 'approved', note: null });
    await sendBack(t.db, p.aina, p.billId, p.key(p.mei), 1000, 'you had the satay too');
    await setClaims(t.db, p.junHao, p.billId, p.key(p.junHao), [i.tomYum]);
    expect(await entry(p.billId, p.mei)).toEqual({ meal: 750, status: 'sent_back', note: 'you had the satay too' });
    expect((await entry(p.billId, p.aina))).toEqual({ meal: 750, status: 'approved', note: null });
    // Mei fixes her ticks: the note goes and she waits again.
    await setClaims(t.db, p.mei, p.billId, p.key(p.mei), [i.tomYum, i.satay]);
    expect(await entry(p.billId, p.mei)).toEqual({ meal: 750 + 2500, status: 'waiting', note: null });
  });

  it('does not touch a waiting meal that did not change', async () => {
    const { p, i } = await sharedPot();
    await setClaims(t.db, p.junHao, p.billId, p.key(p.junHao), [i.tea]);
    expect((await entry(p.billId, p.fariq))).toEqual({ meal: 1500, status: 'approved', note: null });
  });
});

describe('changing the items', () => {
  it('works every meal out again when a price changes, and when an item goes', async () => {
    const p = await table();
    const i = await withItems(p);
    await setClaims(t.db, p.fariq, p.billId, p.key(p.fariq), [i.tomYum, i.tea]);
    await setClaims(t.db, p.mei, p.billId, p.key(p.mei), [i.tomYum]);
    await updateItem(t.db, p.aina, p.billId, i.tomYum, 'Tom yum (large)', '40.00');
    expect(await entry(p.billId, p.fariq)).toEqual({ meal: 2000 + 500, status: 'waiting', note: null });
    expect((await entry(p.billId, p.mei))!.meal).toBe(2000);
    expect((await listed(p.billId))[0]).toEqual(['Tom yum (large)', 4000]);

    await removeItem(t.db, p.aina, p.billId, i.tea);
    expect((await entry(p.billId, p.fariq))!.meal).toBe(2000);
    // Taking away the only thing someone ticked takes their entry with it.
    await removeItem(t.db, p.aina, p.billId, i.tomYum);
    expect(await entry(p.billId, p.fariq)).toBeNull();
    expect(await entry(p.billId, p.mei)).toBeNull();
  });

  it('refuses a price that makes the items more than the bill, a bad price, and a stranger\'s item', async () => {
    const p = await table();
    const i = await withItems(p);
    expect(await refusal(updateItem(t.db, p.aina, p.billId, i.tea, 'Teh tarik', '300.00'))).toMatchObject({ kind: 'validation', message: expect.stringContaining('more than the bill') });
    expect(await refusal(updateItem(t.db, p.aina, p.billId, i.tea, 'Teh tarik', 'lots'))).toMatchObject({ kind: 'validation' });
    expect(await refusal(updateItem(t.db, p.aina, p.billId, i.tea, '   ', '5.00'))).toMatchObject({ kind: 'validation', message: 'Say what it was.' });
    expect(await refusal(updateItem(t.db, p.aina, p.billId, i.tea, 'x'.repeat(61), '5.00'))).toMatchObject({ kind: 'validation' });
    expect((await refusal(updateItem(t.db, p.fariq, p.billId, i.tea, 'Teh', '5.00'))).kind).toBe('forbidden');
    const other = await billFor(t.db, p.aina, p.eventId);
    await addItems(t.db, p.aina, other, 'Soup 9.00');
    expect((await refusal(updateItem(t.db, p.aina, p.billId, await idOf(other, 'Soup'), 'Soup', '9.00'))).kind).toBe('not_found');
    expect((await refusal(removeItem(t.db, p.aina, p.billId, await idOf(other, 'Soup')))).kind).toBe('not_found');
    expect(await listed(p.billId)).toEqual([['Tom yum', 3000], ['Fried rice', 1850], ['Teh tarik', 500], ['Satay', 2500]]);
  });

  it('keeps every meal as it stands when the payer stops splitting by item', async () => {
    const p = await table();
    const i = await withItems(p);
    await setClaims(t.db, p.fariq, p.billId, p.key(p.fariq), [i.rice]);
    await setClaims(t.db, p.mei, p.billId, p.key(p.mei), [i.satay]);
    await approveMeal(t.db, p.aina, p.billId, p.key(p.mei), 2500);
    await stopSplittingByItem(t.db, p.aina, p.billId);
    expect(await listed(p.billId)).toEqual([]);
    expect(await ticks(p.billId)).toBe(0);
    expect(await entry(p.billId, p.fariq)).toEqual({ meal: 1850, status: 'waiting', note: null });
    expect(await entry(p.billId, p.mei)).toEqual({ meal: 2500, status: 'approved', note: null });
    // Typed meals work again.
    await enterMeal(t.db, p.fariq, p.billId, '20.00');
    expect((await entry(p.billId, p.fariq))!.meal).toBe(2000);
    expect((await refusal(stopSplittingByItem(t.db, p.fariq, p.billId))).kind).toBe('forbidden');
  });
});

describe('typed meals while the bill is split by item', () => {
  it('are refused, and Clear takes back your ticks', async () => {
    const p = await table();
    const i = await withItems(p);
    const message = 'This bill is split by item. Tick what you had.';
    expect(await refusal(enterMeal(t.db, p.fariq, p.billId, '10.00'))).toMatchObject({ kind: 'conflict', message });
    expect(await refusal(enterMealFor(t.db, p.aina, p.billId, p.pid(p.fariq), '10.00'))).toMatchObject({ kind: 'conflict', message });
    expect(await refusal(addGuest(t.db, p.aina, p.billId, 'Uncle Lim', '10.00'))).toMatchObject({ kind: 'conflict', message });
    await setClaims(t.db, p.fariq, p.billId, p.key(p.fariq), [i.tomYum]);
    await setClaims(t.db, p.mei, p.billId, p.key(p.mei), [i.tomYum]);
    await clearMeal(t.db, p.fariq, p.billId);
    expect(await entry(p.billId, p.fariq)).toBeNull();
    expect((await entry(p.billId, p.mei))!.meal).toBe(3000);
    expect(await ticks(p.billId)).toBe(1);
  });

  it('are taken away from someone marked as not on the bill, and their shares given back to the others; put back, they start again', async () => {
    const p = await table();
    const i = await withItems(p);
    await setClaims(t.db, p.fariq, p.billId, p.key(p.fariq), [i.tomYum]);
    await setClaims(t.db, p.mei, p.billId, p.key(p.mei), [i.tomYum]);
    await markNotOnBill(t.db, p.aina, p.billId, p.key(p.fariq));
    expect(await entry(p.billId, p.fariq)).toEqual({ meal: null, status: 'not_on_bill', note: null });
    expect((await entry(p.billId, p.mei))!.meal).toBe(3000);
    expect(await ticks(p.billId)).toBe(1);
    await putBack(t.db, p.aina, p.billId, p.key(p.fariq));
    expect(await entry(p.billId, p.fariq)).toBeNull();
  });

  it('are taken away from a guest marked as not on the bill, and a guest put back is not entered', async () => {
    const p = await table();
    const i = await withItems(p);
    await addGuest(t.db, p.aina, p.billId, 'Uncle Lim', '');
    const guest = (await getBillForUser(t.db, p.aina, p.billId)).people.find(person => person.name === 'Uncle Lim')!;
    await setClaims(t.db, p.aina, p.billId, guest.key, [i.tomYum]);
    await setClaims(t.db, p.mei, p.billId, p.key(p.mei), [i.tomYum]);
    await markNotOnBill(t.db, p.aina, p.billId, guest.key);
    expect((await entry(p.billId, p.mei))!.meal).toBe(3000);
    await putBack(t.db, p.aina, p.billId, guest.key);
    const [row] = await t.db.select().from(billPeople).where(eq(billPeople.id, guest.key.replace('guest:', '')));
    expect({ meal: row.mealSen, status: row.status }).toEqual({ meal: null, status: 'not_entered' });
  });
});

describe('someone not on Kabooom once the bill stops being split by item', () => {
  it('can be given a meal, so the bill can still close', async () => {
    const p = await table();
    await withItems(p);
    await addGuest(t.db, p.aina, p.billId, 'Uncle Lim', '');
    const guest = (await getBillForUser(t.db, p.aina, p.billId)).people.find(person => person.name === 'Uncle Lim')!;
    expect((await refusal(enterGuestMeal(t.db, p.aina, p.billId, guest.key, '10.00'))).kind).toBe('conflict');
    await stopSplittingByItem(t.db, p.aina, p.billId);
    await enterGuestMeal(t.db, p.aina, p.billId, guest.key, '10.00');
    const [row] = await t.db.select().from(billPeople).where(eq(billPeople.id, guest.key.replace('guest:', '')));
    expect({ meal: row.mealSen, status: row.status }).toEqual({ meal: 1000, status: 'waiting' });
  });
});

describe('leaving the event, or answering differently, while the bill is open', () => {
  it('cannot be done by someone who ticked, so a share never stays with a person who is gone; once they take their ticks back, it can', async () => {
    const p = await table();
    const i = await withItems(p);
    await setClaims(t.db, p.fariq, p.billId, p.key(p.fariq), [i.tomYum]);
    await setClaims(t.db, p.mei, p.billId, p.key(p.mei), [i.tomYum]);
    await approveMeal(t.db, p.aina, p.billId, p.key(p.mei), 1500);
    // Their ticks tie them to the bill as a typed meal would: they cannot leave, be removed, or delete their account.
    expect((await refusal(leaveEvent(t.db, p.fariq, p.eventId, now))).kind).toBe('conflict');
    expect((await refusal(removeMember(t.db, p.aina, p.eventId, p.pid(p.fariq), now))).kind).toBe('conflict');
    expect((await refusal(deleteAccount(t.db, p.fariq, now))).kind).toBe('conflict');
    expect(await entry(p.billId, p.fariq)).toEqual({ meal: 1500, status: 'waiting', note: null });
    expect(await entry(p.billId, p.mei)).toEqual({ meal: 1500, status: 'approved', note: null });
    expect(await ticks(p.billId)).toBe(2);
    // Taking the ticks back is what lets them go, and the dish is all Mei's, to be approved again.
    await clearMeal(t.db, p.fariq, p.billId);
    expect(await entry(p.billId, p.mei)).toEqual({ meal: 3000, status: 'waiting', note: null });
    await leaveEvent(t.db, p.fariq, p.eventId, now);
    expect(await entry(p.billId, p.fariq)).toBeNull();
    expect(await entry(p.billId, p.mei)).toEqual({ meal: 3000, status: 'waiting', note: null });
    expect(await ticks(p.billId)).toBe(1);
  });

  it('is not what saying Maybe or Can\'t go does to a share: they stay on the bill with what they ticked, as a typed meal would', async () => {
    const p = await table();
    const i = await withItems(p);
    await setClaims(t.db, p.fariq, p.billId, p.key(p.fariq), [i.tomYum]);
    await setClaims(t.db, p.mei, p.billId, p.key(p.mei), [i.tomYum]);
    await setAnswer(t.db, p.fariq, p.eventId, 'declined', now);
    expect(await entry(p.billId, p.fariq)).toEqual({ meal: 1500, status: 'waiting', note: null });
    expect(await entry(p.billId, p.mei)).toEqual({ meal: 1500, status: 'waiting', note: null });
    expect(await ticks(p.billId)).toBe(2);
    const view = await getBillForUser(t.db, p.aina, p.billId);
    expect(view.items.find(item => item.name === 'Tom yum')!.claimants.map(claimant => claimant.name).sort()).toEqual(['Fariq', 'Mei']);
    // Worked out again later by someone else's change, the dish is still shared with him: nothing slides to Mei alone.
    await setClaims(t.db, p.mei, p.billId, p.key(p.mei), [i.tomYum, i.satay]);
    expect(await entry(p.billId, p.mei)).toEqual({ meal: 1500 + 2500, status: 'waiting', note: null });
    expect(await entry(p.billId, p.fariq)).toEqual({ meal: 1500, status: 'waiting', note: null });
    // And he can still change his own ticks, since he is still on the bill.
    await setClaims(t.db, p.fariq, p.billId, p.key(p.fariq), [i.tea]);
    expect(await entry(p.billId, p.fariq)).toEqual({ meal: 500, status: 'waiting', note: null });
    expect(await entry(p.billId, p.mei)).toEqual({ meal: 3000 + 2500, status: 'waiting', note: null });
  });

  it('is never needed for a guest, who is only ever marked off the bill, not taken out of it', async () => {
    const p = await table();
    const i = await withItems(p);
    await addGuest(t.db, p.aina, p.billId, 'Uncle Lim', '');
    const guest = (await getBillForUser(t.db, p.aina, p.billId)).people.find(person => person.name === 'Uncle Lim')!;
    await setClaims(t.db, p.aina, p.billId, guest.key, [i.satay]);
    await setClaims(t.db, p.mei, p.billId, p.key(p.mei), [i.satay]);
    // Marked off, the guest's ticks go and Mei has the whole dish; the guest's row is still there, with nothing.
    await markNotOnBill(t.db, p.aina, p.billId, guest.key);
    expect((await entry(p.billId, p.mei))!.meal).toBe(2500);
    const rows = await t.db.select().from(billPeople).where(and(eq(billPeople.billId, p.billId), eq(billPeople.id, guest.key.replace('guest:', ''))));
    expect(rows.map(row => ({ meal: row.mealSen, status: row.status }))).toEqual([{ meal: null, status: 'not_on_bill' }]);
    expect(await ticks(p.billId)).toBe(1);
  });
});

describe('the bill\'s total and how it is split', () => {
  it('cannot drop below the items, nor become an equal split, while there are items', async () => {
    const p = await table();
    await withItems(p);
    expect(await refusal(updateBill(t.db, p.aina, p.billId, { total: '70.00' })))
      .toMatchObject({ kind: 'validation', message: "The items add up to RM 78.50, more than that. Change the items first." });
    await updateBill(t.db, p.aina, p.billId, { total: '78.50' });
    expect(await refusal(updateBill(t.db, p.aina, p.billId, { splitMode: 'equal' })))
      .toMatchObject({ kind: 'conflict', message: 'Stop splitting by item first, then change the split.' });
    await stopSplittingByItem(t.db, p.aina, p.billId);
    await updateBill(t.db, p.aina, p.billId, { splitMode: 'equal' });
  });

  it('keeps the currency the items were priced in: an edit never changes it', async () => {
    const p = await table();
    await withItems(p);
    // A ringgit bill ignores a currency sent with an edit, as every edit does: the form sends the bill's own.
    await updateBill(t.db, p.aina, p.billId, { currency: 'CHF', total: '100.00' });
    expect((await t.db.select({ currency: bills.currency }).from(bills).where(eq(bills.id, p.billId)))[0].currency).toBe('MYR');
    // A bill in francs refuses another currency outright, and its items stay in francs.
    const francs = await billFor(t.db, p.aina, p.eventId, { currency: 'CHF', total: '120.00', ringgit: '588.55' });
    await addItems(t.db, p.aina, francs, 'Fondue 54.50');
    expect(await refusal(updateBill(t.db, p.aina, francs, { currency: 'MYR', total: '120.00' })))
      .toMatchObject({ kind: 'conflict', message: "A bill's currency can't be changed. Delete it and add it again." });
    expect(await listed(francs)).toEqual([['Fondue', 5450]]);
  });

  it('takes its items with it when the bill is deleted', async () => {
    const p = await table();
    const i = await withItems(p);
    await setClaims(t.db, p.fariq, p.billId, p.key(p.fariq), [i.tea]);
    await t.db.delete(bills).where(eq(bills.id, p.billId));
    expect(await listed(p.billId)).toEqual([]);
    expect(await ticks(p.billId)).toBe(0);
  });
});

describe('closing', () => {
  it('gives exactly the shares the same meals typed in would give, and shares what nobody ticked like the service charge', async () => {
    // Two identical tables: one types its meals, one gets them from dishes. Items: 24.00 of dishes, and RM 3.50 of them nobody ticks.
    const typed = await table();
    const itemised = await table();
    await addItems(t.db, itemised.aina, itemised.billId, 'Soup 20.00\nRice 10.00\nBeef 30.00\nTea 15.00\nSpare dessert 3.50');
    const [soup, rice, beef, tea] = await Promise.all(['Soup', 'Rice', 'Beef', 'Tea'].map(name => idOf(itemised.billId, name)));
    await setClaims(t.db, itemised.aina, itemised.billId, itemised.key(itemised.aina), [soup, tea]);       // 10.00 + 15.00 = 25.00
    await setClaims(t.db, itemised.fariq, itemised.billId, itemised.key(itemised.fariq), [soup, rice]);    // 10.00 + 10.00 = 20.00
    await setClaims(t.db, itemised.junHao, itemised.billId, itemised.key(itemised.junHao), [beef]);        // 30.00
    await setClaims(t.db, itemised.mei, itemised.billId, itemised.key(itemised.mei), [beef]);              // beef is Jun Hao's and Mei's: 15.00 each
    // Typed: the meals those ticks come to.
    const meals = { aina: 2500, fariq: 2000, junHao: 1500, mei: 1500 };
    await enterMeal(t.db, typed.aina, typed.billId, '25.00');
    await enterMealFor(t.db, typed.aina, typed.billId, typed.pid(typed.fariq), '20.00');
    await enterMealFor(t.db, typed.aina, typed.billId, typed.pid(typed.junHao), '15.00');
    await enterMealFor(t.db, typed.aina, typed.billId, typed.pid(typed.mei), '15.00');
    for (const who of [itemised.fariq, itemised.junHao, itemised.mei]) {
      const row = (await entry(itemised.billId, who))!;
      await approveMeal(t.db, itemised.aina, itemised.billId, itemised.key(who), row.meal!);
    }
    expect([(await entry(itemised.billId, itemised.aina))!.meal, (await entry(itemised.billId, itemised.fariq))!.meal,
      (await entry(itemised.billId, itemised.junHao))!.meal, (await entry(itemised.billId, itemised.mei))!.meal])
      .toEqual([meals.aina, meals.fariq, meals.junHao, meals.mei]);

    await closeBill(t.db, typed.aina, typed.billId);
    await closeBill(t.db, itemised.aina, itemised.billId);
    const shares = async (p: Table) => (await getBillForUser(t.db, p.aina, p.billId)).people.map(person => [person.name, person.share?.amountSen]);
    expect(await shares(itemised)).toEqual(await shares(typed));
    const total = (await shares(itemised)).reduce((sum, [, amount]) => sum + (amount as number), 0);
    expect(total).toBe(27550);
  });
});

describe('what a person has when every operation has run', () => {
  it('is always what their ticks come to, whatever order things happened in', async () => {
    const p = await table();
    const i = await withItems(p);
    const everyone = [p.aina, p.fariq, p.junHao, p.mei];
    // A run of mixed operations by different people.
    await setClaims(t.db, p.fariq, p.billId, p.key(p.fariq), [i.tomYum, i.rice]);
    await setClaims(t.db, p.mei, p.billId, p.key(p.mei), [i.tomYum, i.satay]);
    await approveMeal(t.db, p.aina, p.billId, p.key(p.mei), (await entry(p.billId, p.mei))!.meal!);
    await setClaims(t.db, p.junHao, p.billId, p.key(p.junHao), [i.tomYum, i.satay, i.tea]);
    await updateItem(t.db, p.aina, p.billId, i.satay, 'Satay (large)', '31.00');
    await setClaims(t.db, p.aina, p.billId, p.key(p.aina), [i.satay]);
    await markNotOnBill(t.db, p.aina, p.billId, p.key(p.mei));
    await addItems(t.db, p.aina, p.billId, 'Cendol 7.00');
    await setClaims(t.db, p.fariq, p.billId, p.key(p.fariq), [i.tomYum, i.rice, await idOf(p.billId, 'Cendol')]);
    await removeItem(t.db, p.aina, p.billId, i.tea);
    await putBack(t.db, p.aina, p.billId, p.key(p.mei));
    await setClaims(t.db, p.mei, p.billId, p.key(p.mei), [i.satay]);

    // What the ticks come to, worked out afresh from the tables.
    const items = (await itemRows(p.billId)).map(item => ({ id: item.id, amountMinor: item.amountMinor }));
    const order = everyone.map(who => p.key(who));
    const rows = await t.db.select().from(billItemClaims);
    const claims = new Map<string, string[]>();
    for (const item of items) {
      const holders: string[] = [];
      for (const who of everyone) {
        const person = (await t.db.select().from(billPeople).where(eq(billPeople.participantId, p.pid(who))))[0];
        if (person && rows.some(row => row.itemId === item.id && row.billPersonId === person.id)) holders.push(p.key(who));
      }
      claims.set(item.id, order.filter(key => holders.includes(key)));
    }
    const expected = mealsFromItems(items, claims);
    for (const who of everyone) {
      const row = await entry(p.billId, who);
      expect(row?.meal ?? null, who.name).toBe(expected.get(p.key(who)) ?? null);
    }
  });

  it('holds when two people tick the same dish at the same moment', async () => {
    const p = await table();
    const i = await withItems(p);
    await Promise.all([
      setClaims(t.db, p.fariq, p.billId, p.key(p.fariq), [i.tomYum]),
      setClaims(t.db, p.junHao, p.billId, p.key(p.junHao), [i.tomYum]),
      setClaims(t.db, p.mei, p.billId, p.key(p.mei), [i.tomYum]),
    ]);
    const meals = [(await entry(p.billId, p.fariq))!.meal, (await entry(p.billId, p.junHao))!.meal, (await entry(p.billId, p.mei))!.meal];
    expect(meals).toEqual([1000, 1000, 1000]);
  });
});

describe('what the bill shows', () => {
  it('lists the items with who ticked each, the viewer\'s own portion, and what nobody has ticked', async () => {
    const p = await table();
    const i = await withItems(p);
    await setClaims(t.db, p.fariq, p.billId, p.key(p.fariq), [i.tomYum, i.rice]);
    await setClaims(t.db, p.mei, p.billId, p.key(p.mei), [i.tomYum]);

    const asFariq = await getBillForUser(t.db, p.fariq, p.billId);
    expect(asFariq.items.map(item => [item.name, item.amountMinor, item.claimants.map(c => c.name), item.yourPortionMinor])).toEqual([
      ['Tom yum', 3000, ['Fariq', 'Mei'], 1500],
      ['Fried rice', 1850, ['Fariq'], 1850],
      ['Teh tarik', 500, [], null],
      ['Satay', 2500, [], null],
    ]);
    expect(asFariq.items[0].claimants.map(c => c.isYou)).toEqual([true, false]);
    expect(asFariq.itemsTotalMinor).toBe(7850);
    expect(asFariq.unclaimedMinor).toBe(3000);
    expect(asFariq.you!.ticked.sort()).toEqual([i.tomYum, i.rice].sort());
    expect(asFariq.people.find(person => person.name === 'Mei')!.ticked).toEqual([i.tomYum]);
    // Someone who ticked nothing has nothing of their own.
    const asJunHao = await getBillForUser(t.db, p.junHao, p.billId);
    expect(asJunHao.items.every(item => item.yourPortionMinor === null)).toBe(true);
    expect(asJunHao.you!.ticked).toEqual([]);
    // The meals are the ordinary ones.
    expect(asFariq.people.find(person => person.name === 'Fariq')).toMatchObject({ mealSen: 3350, status: 'waiting' });
  });

  it('has no items on a bill that was never split by item', async () => {
    const p = await table();
    const view = await getBillForUser(t.db, p.fariq, p.billId);
    expect(view).toMatchObject({ items: [], itemsTotalMinor: 0, unclaimedMinor: 0 });
    expect(view.people.every(person => person.ticked.length === 0)).toBe(true);
  });

  it('keeps showing them once the bill is closed, with the portions that came out', async () => {
    const p = await table();
    await addItems(t.db, p.aina, p.billId, 'Pot 10.00\nTea 4.00');
    const pot = await idOf(p.billId, 'Pot');
    const tea = await idOf(p.billId, 'Tea');
    await setClaims(t.db, p.aina, p.billId, p.key(p.aina), [pot, tea]);
    await setClaims(t.db, p.fariq, p.billId, p.key(p.fariq), [pot]);
    await setClaims(t.db, p.junHao, p.billId, p.key(p.junHao), [pot]);
    for (const who of [p.fariq, p.junHao]) await approveMeal(t.db, p.aina, p.billId, p.key(who), (await entry(p.billId, who))!.meal!);
    await markNotOnBill(t.db, p.aina, p.billId, p.key(p.mei));
    await closeBill(t.db, p.aina, p.billId);
    const asJunHao = await getBillForUser(t.db, p.junHao, p.billId);
    expect(asJunHao.items.map(item => [item.name, item.claimants.map(c => c.name), item.yourPortionMinor])).toEqual([
      ['Pot', ['Aina', 'Fariq', 'Jun Hao'], 333],
      ['Tea', ['Aina'], null],
    ]);
    // Ticking is for an open bill.
    expect((await refusal(setClaims(t.db, p.fariq, p.billId, p.key(p.fariq), [tea]))).message).toBe('This bill is closed.');
  });
});

describe('reading the items off the receipt', () => {
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 250]);
  const readerOf = (reading: ItemsReading | null, during?: () => Promise<unknown>): ReceiptReader => ({
    kind: 'fake',
    read: async () => null,
    readItems: async () => { await during?.(); return reading; },
  });
  const soup: ItemsReading = { currency: 'MYR', items: [{ name: 'Tom yum', amountMinor: 3800 }, { name: 'Fried rice', amountMinor: 1850 }] };
  const withPhoto = async (p: Table) => billFor(t.db, p.aina, p.eventId, { photo: JPEG });

  it('lists what it read, in order, for the payer to check, and ticks nothing', async () => {
    const p = await table();
    const billId = await withPhoto(p);
    expect(await readItemsFromReceipt({ db: t.db, reader: readerOf(soup) }, p.aina, billId)).toBe(2);
    expect(await listed(billId)).toEqual([['Tom yum', 3800], ['Fried rice', 1850]]);
    expect(await ticks(billId)).toBe(0);
    const line = (await listActivity(t.db, p.aina)).rows.find(row => row.kind === 'bill_edited' && row.billId === billId)!;
    expect(line.details.changes).toEqual([{ field: 'items', to: 'split by item (2 items read from the receipt)' }]);
  });

  it('is the payer\'s and the organiser\'s, and an outsider is told nothing exists', async () => {
    const p = await table();
    const billId = await withPhoto(p);
    expect((await refusal(readItemsFromReceipt({ db: t.db, reader: readerOf(soup) }, p.fariq, billId))).kind).toBe('forbidden');
    expect((await refusal(readItemsFromReceipt({ db: t.db, reader: readerOf(soup) }, p.sam, billId))).kind).toBe('not_found');
    expect(await listed(billId)).toEqual([]);
  });

  it('needs a photo, a reader that reads items, and a bill with no items yet', async () => {
    const p = await table();
    const noPhoto = p.billId;
    expect(await refusal(readItemsFromReceipt({ db: t.db, reader: readerOf(soup) }, p.aina, noPhoto))).toMatchObject({ kind: 'conflict', message: 'Add a receipt photo to the bill first.' });
    const billId = await withPhoto(p);
    expect(await refusal(readItemsFromReceipt({ db: t.db, reader: null }, p.aina, billId))).toMatchObject({ message: "Reading items from a receipt isn't set up. Type them instead." });
    expect(await refusal(readItemsFromReceipt({ db: t.db, reader: { kind: 'fake', read: async () => null } }, p.aina, billId))).toMatchObject({ kind: 'conflict' });
    await addItems(t.db, p.aina, billId, 'Soup 9.00');
    expect(await refusal(readItemsFromReceipt({ db: t.db, reader: readerOf(soup) }, p.aina, billId))).toMatchObject({ kind: 'conflict', message: 'This bill already has items.' });
    expect(await listed(billId)).toEqual([['Soup', 900]]);
  });

  it('is refused, with the reason, when nothing could be read, the currency differs, or it adds up to more than the bill', async () => {
    const p = await table();
    const billId = await withPhoto(p);
    expect(await refusal(readItemsFromReceipt({ db: t.db, reader: readerOf(null) }, p.aina, billId))).toMatchObject({ message: "Couldn't read the items from this receipt. Type them instead." });
    expect(await refusal(readItemsFromReceipt({ db: t.db, reader: readerOf({ currency: 'CHF', items: [{ name: 'Fondue', amountMinor: 2450 }] }) }, p.aina, billId)))
      .toMatchObject({ message: 'The receipt is in CHF, not MYR. Type the items instead.' });
    expect(await refusal(readItemsFromReceipt({ db: t.db, reader: readerOf({ currency: 'MYR', items: [{ name: 'Banquet', amountMinor: 30000 }] }) }, p.aina, billId)))
      .toMatchObject({ message: "What it read adds up to RM 300.00, more than the bill's RM 275.50. Type the items instead." });
    expect(await listed(billId)).toEqual([]);
  });

  // Each reading is a call to Google, on an allowance everyone on Kabooom shares.
  it('is refused, without asking the reader, once someone has had a lot of receipts read in a few minutes', async () => {
    const p = await table();
    const billId = await withPhoto(p);
    for (let i = 0; i < MAX_READINGS; i++) await countReading(t.db, p.aina.id);
    const asked = vi.fn(async () => soup);
    const reader: ReceiptReader = { kind: 'fake', read: async () => null, readItems: asked };
    expect(await refusal(readItemsFromReceipt({ db: t.db, reader }, p.aina, billId)))
      .toMatchObject({ kind: 'limit', message: "That's a lot of receipts in a few minutes. Type the items, or try again in 10 minutes." });
    expect(asked).not.toHaveBeenCalled();
    expect(await listed(billId)).toEqual([]);
  });

  it('asks the reader with no lock held, and refuses a bill that changed while it was reading', async () => {
    const p = await table();
    const billId = await withPhoto(p);
    // The reader takes the bill's lock itself, as a typed meal would: it could not, if the rule were still holding it.
    const reader = readerOf(soup, () => enterMeal(t.db, p.fariq, billId, '10.00'));
    expect(await readItemsFromReceipt({ db: t.db, reader }, p.aina, billId)).toBe(2);
    expect((await entry(billId, p.fariq))!.meal).toBe(1000);
    // Someone listed items while it was reading: what it read is not saved over them.
    const other = await withPhoto(p);
    const racing = readerOf(soup, () => addItems(t.db, p.aina, other, 'Soup 9.00'));
    expect(await refusal(readItemsFromReceipt({ db: t.db, reader: racing }, p.aina, other))).toMatchObject({ message: 'This bill already has items.' });
    expect(await listed(other)).toEqual([['Soup', 900]]);
  });
});
