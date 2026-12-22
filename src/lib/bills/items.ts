import { and, eq, max } from 'drizzle-orm';
import type { Db } from '../db/client';
import { billItemClaims, billItems, billPeople, billPhotos } from '../db/schema';
import { formatMinor, parseMinor } from '../currency';
import { conflict, forbidden, limitExceeded, notFound, validation } from '../errors';
import { newId } from '../ids';
import { countReading } from '../receipts/limit';
import type { ReceiptReader } from '../receipts/reader';
import type { SessionUser } from '../session';
import { mustManage, withBillLock, type BillContext } from './access';
import { claimantsOf, itemsOf, itemsTotal, recomputeMeals, ticksOf } from './item-store';
import { cleanItemName, MAX_ITEM_NAME, MAX_ITEMS, parseItemLines } from './item-split';
import { recordBillActivity, subjectOf } from './log';
import { isGoing, mustBeOpen, mustSplitByMeal, NOT_ON_BILL, personOf } from './write';

/**
 * Splitting a bill by item (Spec §3): the payer or organiser lists what was ordered, everyone ticks what they had, and each
 * meal is worked out from the ticks (`recomputeMeals` in item-store.ts) and goes through the approvals meals always have. A
 * bill is split by item exactly while it has items.
 */

const STALE_ITEM = "One of those items isn't on this bill any more. Check it again.";
const NEEDS_NAME = 'Say what it was.';
const NEEDS_PRICE = 'Enter a price, like 12.50.';

/** Items can't add up to more than the bill (Spec §3.7). */
function mustFit(bill: BillContext, itemsSum: number): void {
  if (itemsSum > bill.ownTotal) {
    throw validation({ items: `The items add up to ${formatMinor(itemsSum, bill.currency)}, more than the bill's ${formatMinor(bill.ownTotal, bill.currency)}.` });
  }
}

/** The line that tells the organiser (and the person who did it) how the items changed. */
const itemsLine = (tx: Db, actor: SessionUser, bill: BillContext, to: string) =>
  recordBillActivity(tx, actor, bill, 'bill_edited', { changes: [{ field: 'items', to }] }, facts => [facts.hostUserId]);

/**
 * Lists items from lines typed or pasted, "Tom yum 38.00", after any already there. Only the payer or the organiser. All of
 * them or none: a line that can't be read, or items that would add up to more than the bill, save nothing. Returns how many
 * were added.
 */
export async function addItems(db: Db, actor: SessionUser, billId: string, text: string): Promise<number> {
  return withBillLock(db, actor, billId, async (tx, bill) => {
    mustManage(bill);
    mustBeOpen(bill);
    mustSplitByMeal(bill);
    const parsed = parseItemLines(text, bill.currency);
    if ('error' in parsed) throw validation({ items: parsed.error });
    if (parsed.items.length === 0) throw validation({ items: 'Type at least one item, like Tom yum 38.00.' });
    const existing = await itemsOf(tx, bill.billId);
    if (existing.length + parsed.items.length > MAX_ITEMS) throw limitExceeded(`A bill can list ${MAX_ITEMS} items at most.`);
    mustFit(bill, existing.reduce((sum, item) => sum + item.amountMinor, 0) + parsed.items.reduce((sum, item) => sum + item.amountMinor, 0));
    const [{ last }] = await tx.select({ last: max(billItems.position) }).from(billItems).where(eq(billItems.billId, bill.billId));
    await tx.insert(billItems).values(parsed.items.map((item, index) => ({
      id: newId(), billId: bill.billId, name: item.name, amountMinor: item.amountMinor, position: (last ?? -1) + 1 + index,
    })));
    await itemsLine(tx, actor, bill, existing.length === 0 ? `split by item (${parsed.items.length} items listed)` : `${parsed.items.length} more items listed`);
    return parsed.items.length;
  });
}

/** An item of this bill, or not_found. */
async function itemOf(tx: Db, bill: BillContext, itemId: string) {
  const [item] = await tx.select().from(billItems).where(and(eq(billItems.id, itemId), eq(billItems.billId, bill.billId)));
  if (!item) throw notFound();
  return item;
}

/** Changes an item's name and price. Whoever ticked it has their meal worked out again. Only the payer or the organiser. */
export async function updateItem(db: Db, actor: SessionUser, billId: string, itemId: string, name: string, price: string): Promise<void> {
  await withBillLock(db, actor, billId, async (tx, bill) => {
    mustManage(bill);
    mustBeOpen(bill);
    mustSplitByMeal(bill);
    const item = await itemOf(tx, bill, itemId);
    const fields: Record<string, string> = {};
    const cleaned = cleanItemName(name);
    if (cleaned === '') fields.name = NEEDS_NAME;
    else if (cleaned.length > MAX_ITEM_NAME) fields.name = `Keep the name to ${MAX_ITEM_NAME} characters or fewer.`;
    const amountMinor = parseMinor(price, bill.currency);
    if (amountMinor === null || amountMinor < 1) fields.price = NEEDS_PRICE;
    if (Object.keys(fields).length > 0) throw validation(fields);
    if (cleaned === item.name && amountMinor === item.amountMinor) return;
    mustFit(bill, (await itemsTotal(tx, bill.billId)) - item.amountMinor + amountMinor!);
    await tx.update(billItems).set({ name: cleaned, amountMinor: amountMinor! }).where(eq(billItems.id, item.id));
    if (amountMinor !== item.amountMinor) await recomputeMeals(tx, bill, await claimantsOf(tx, [item.id]));
    await itemsLine(tx, actor, bill, 'items changed');
  });
}

/** Takes an item off the list. Whoever ticked it has their meal worked out again, and loses their entry if it was all they had. */
export async function removeItem(db: Db, actor: SessionUser, billId: string, itemId: string): Promise<void> {
  await withBillLock(db, actor, billId, async (tx, bill) => {
    mustManage(bill);
    mustBeOpen(bill);
    mustSplitByMeal(bill);
    const item = await itemOf(tx, bill, itemId);
    const holders = await claimantsOf(tx, [item.id]);
    await tx.delete(billItems).where(eq(billItems.id, item.id));
    await recomputeMeals(tx, bill, holders);
    await itemsLine(tx, actor, bill, 'items changed');
  });
}

/**
 * Stops splitting by item: the items and ticks go, and every meal stays as it stands, so the bill carries on as one with typed
 * meals (Spec §3.6). Only the payer or the organiser.
 */
export async function stopSplittingByItem(db: Db, actor: SessionUser, billId: string): Promise<void> {
  await withBillLock(db, actor, billId, async (tx, bill) => {
    mustManage(bill);
    mustBeOpen(bill);
    mustSplitByMeal(bill);
    if ((await itemsOf(tx, bill.billId)).length === 0) return;
    await tx.delete(billItems).where(eq(billItems.billId, bill.billId));
    await itemsLine(tx, actor, bill, 'stopped splitting by item');
  });
}

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every(id => b.has(id));

/**
 * Sets the items a person had, replacing what they ticked before. A member ticks for themselves; the payer and the organiser
 * may tick for anyone on the bill, people not on Kabooom included. Each meal that moves is worked out again (Spec §3.5), and
 * ticking nothing takes the person's entry back. The same ticks again change nothing.
 */
export async function setClaims(db: Db, actor: SessionUser, billId: string, personKey: string, itemIds: readonly string[]): Promise<void> {
  await withBillLock(db, actor, billId, async (tx, bill) => {
    mustBeOpen(bill);
    mustSplitByMeal(bill);
    const person = await personOf(tx, bill, personKey);
    const isSelf = person.kind === 'member' && person.participantId === bill.actorParticipantId;
    if (!isSelf && !bill.canManage) throw forbidden();
    if (person.row?.status === 'not_on_bill') {
      throw conflict(isSelf ? NOT_ON_BILL : `${person.name} is marked as not on this bill. Put them back first.`);
    }
    const items = await itemsOf(tx, bill.billId);
    const wanted = new Set(itemIds);
    const onBill = new Set(items.map(item => item.id));
    if ([...wanted].some(id => !onBill.has(id))) throw conflict(STALE_ITEM);
    // Only someone the bill lists: Going, or already on it. A stale page can't put a Maybe member on it (spec §6.2.4).
    if (person.kind === 'member' && !person.row && !isSelf && !(await isGoing(tx, person.participantId))) {
      throw conflict(`${person.name} isn't going, so isn't on this bill.`);
    }
    if (wanted.size === 0 && !person.row) return;
    const before = person.row ? await ticksOf(tx, person.row.id) : new Set<string>();
    if (person.row && sameSet(before, wanted) && (person.row.status === 'waiting' || person.row.status === 'approved')) return;

    // A member's first tick gives them their row on the bill, as their first typed meal would.
    let rowId = person.row?.id;
    if (!rowId) {
      rowId = newId();
      await tx.insert(billPeople).values({ id: rowId, billId: bill.billId, participantId: person.kind === 'member' ? person.participantId : null, status: 'not_entered' });
    }
    await tx.delete(billItemClaims).where(eq(billItemClaims.billPersonId, rowId));
    if (wanted.size > 0) await tx.insert(billItemClaims).values([...wanted].map(itemId => ({ itemId, billPersonId: rowId! })));
    // Only a dish whose ticks changed moves anyone else's share of it.
    const moved = [...before, ...wanted].filter(id => before.has(id) !== wanted.has(id));
    const affected = await claimantsOf(tx, moved);
    affected.add(rowId);
    await recomputeMeals(tx, bill, affected, { rowId, by: isSelf ? 'self' : 'manager' });
    if (wanted.size === 0) return;

    const [row] = await tx.select({ mealSen: billPeople.mealSen }).from(billPeople).where(eq(billPeople.id, rowId));
    const amountSen = row?.mealSen ?? 0;
    if (isSelf) {
      await recordBillActivity(tx, actor, bill, 'meal_entered', { amountSen }, () => []);
    } else {
      const subject = await subjectOf(tx, { participantId: person.kind === 'member' ? person.participantId : null, name: person.name });
      await recordBillActivity(tx, actor, bill, 'meal_entered_for', { amountSen, ...subject }, () => [subject.subjectUserId]);
    }
  });
}

/**
 * Lists the items off the bill's receipt photo, for the payer or organiser to check (Spec §3.9). Only while the bill has no
 * items yet. The reader is asked with no lock held, since it can take a while: the bill is looked at first, and looked at again
 * when saving, so a bill that changed meanwhile is refused rather than overwritten. What it reads is only a list: nothing is
 * ticked. It is refused, with the reason, when the reading fails, is in another currency than the bill, or adds up to more than
 * the bill. Returns how many items it listed.
 */
export async function readItemsFromReceipt(deps: { db: Db; reader: ReceiptReader | null }, actor: SessionUser, billId: string): Promise<number> {
  const { db, reader } = deps;
  const ready = await withBillLock(db, actor, billId, async (tx, bill) => {
    mustManage(bill);
    mustBeOpen(bill);
    mustSplitByMeal(bill);
    if ((await itemsOf(tx, bill.billId)).length > 0) throw conflict('This bill already has items.');
    const [photo] = await tx.select({ contentType: billPhotos.contentType, data: billPhotos.data }).from(billPhotos).where(eq(billPhotos.billId, bill.billId));
    if (!photo) throw conflict('Add a receipt photo to the bill first.');
    return { currency: bill.currency, photo };
  });
  if (!reader?.readItems) throw conflict("Reading items from a receipt isn't set up. Type them instead.");
  if (!(await countReading(db, actor.id))) throw limitExceeded("That's a lot of receipts in a few minutes. Type the items, or try again in 10 minutes.");
  const reading = await reader.readItems({ bytes: new Uint8Array(ready.photo.data), contentType: ready.photo.contentType });
  if (!reading) throw conflict("Couldn't read the items from this receipt. Type them instead.");
  if (reading.currency !== ready.currency) throw conflict(`The receipt is in ${reading.currency}, not ${ready.currency}. Type the items instead.`);

  return withBillLock(db, actor, billId, async (tx, bill) => {
    mustManage(bill);
    mustBeOpen(bill);
    mustSplitByMeal(bill);
    if ((await itemsOf(tx, bill.billId)).length > 0) throw conflict('This bill already has items.');
    const read = reading.items.slice(0, MAX_ITEMS);
    const sum = read.reduce((total, item) => total + item.amountMinor, 0);
    if (sum > bill.ownTotal) {
      throw conflict(`What it read adds up to ${formatMinor(sum, bill.currency)}, more than the bill's ${formatMinor(bill.ownTotal, bill.currency)}. Type the items instead.`);
    }
    await tx.insert(billItems).values(read.map((item, index) => ({ id: newId(), billId: bill.billId, name: item.name, amountMinor: item.amountMinor, position: index })));
    await itemsLine(tx, actor, bill, `split by item (${read.length} items read from the receipt)`);
    return read.length;
  });
}
