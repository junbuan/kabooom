import { and, asc, eq, inArray, sum } from 'drizzle-orm';
import type { Db } from '../db/client';
import { billItemClaims, billItems, billPeople, participants } from '../db/schema';
import type { BillContext } from './access';
import { mealsFromItems } from './item-split';
import { loadOpenPeople } from './read';

/**
 * What a bill split by item keeps (split-by-item design): its items, who ticked each, and the one place a meal that comes from
 * ticks is written. Kept apart from the rules in items.ts so that write.ts can ask about items without a circle.
 */

/** What an entry rule says on a bill that has items, since the meal is worked out from the ticks. */
export const ITEMISED = 'This bill is split by item. Tick what you had.';

export type ItemRow = typeof billItems.$inferSelect;

/** A bill's items in the order they were listed. */
export async function itemsOf(tx: Db, billId: string): Promise<ItemRow[]> {
  return tx.select().from(billItems).where(eq(billItems.billId, billId)).orderBy(asc(billItems.position), asc(billItems.id));
}

/** Whether the bill is split by item: exactly while it has items. */
export async function hasItems(tx: Db, billId: string): Promise<boolean> {
  const [item] = await tx.select({ id: billItems.id }).from(billItems).where(eq(billItems.billId, billId)).limit(1);
  return item !== undefined;
}

/** What the items add up to, in the bill's currency. */
export async function itemsTotal(tx: Db, billId: string): Promise<number> {
  const [row] = await tx.select({ total: sum(billItems.amountMinor) }).from(billItems).where(eq(billItems.billId, billId));
  return Number(row?.total ?? 0);
}

/** The items a person ticked, by item id. `billPersonId` is their row on the bill. */
export async function ticksOf(tx: Db, billPersonId: string): Promise<Set<string>> {
  const rows = await tx.select({ itemId: billItemClaims.itemId }).from(billItemClaims).where(eq(billItemClaims.billPersonId, billPersonId));
  return new Set(rows.map(row => row.itemId));
}

/** The rows of everyone who ticked any of these items. */
export async function claimantsOf(tx: Db, itemIds: readonly string[]): Promise<Set<string>> {
  if (itemIds.length === 0) return new Set();
  const rows = await tx.select({ billPersonId: billItemClaims.billPersonId }).from(billItemClaims).where(inArray(billItemClaims.itemId, [...itemIds]));
  return new Set(rows.map(row => row.billPersonId));
}

/**
 * Takes away every tick a person has, and says whose meals that moves: the rows of everyone who ticked what they ticked, to be
 * worked out again once the caller has dealt with the person's own row.
 */
export async function releaseTicks(tx: Db, billPersonId: string): Promise<Set<string>> {
  const mine = await ticksOf(tx, billPersonId);
  await tx.delete(billItemClaims).where(eq(billItemClaims.billPersonId, billPersonId));
  const others = await claimantsOf(tx, [...mine]);
  others.delete(billPersonId);
  return others;
}

/** Who is making the change, when one person's own entry is what is being written (the others follow from it). */
export interface Driver {
  /** Their row on the bill. */
  rowId: string;
  /** Ticking for themselves, or the payer or organiser ticking for them. */
  by: 'self' | 'manager';
}

/**
 * Works out the meals of `affected` (rows on the bill) from the items and ticks as stored, and writes those that differ
 * (Spec §3.5). It is the only place a meal that comes from ticks is written, so a person with ticks always has the meal their
 * ticks give.
 *
 * - Nothing ticked any more: a member's entry goes, as Clear does; someone not on Kabooom is "not entered" again.
 * - The driver (the person whose entry was just written, or the one ticked for) is entered as a typed meal would be: waiting,
 *   unless the payer or the organiser (approved), or the payer or organiser ticking for someone, which approves a member at once
 *   and leaves someone not on Kabooom waiting.
 * - Anyone else whose meal moved because a dish they share changed hands is changed with it: an approved meal goes back to
 *   waiting, so the payer approves the amount they actually see; a meal that is waiting or sent back stays so. The payer's and
 *   the organiser's own stay approved.
 * - A meal that did not change, and is waiting or approved, is left alone, as saving the same amount again always is.
 */
export async function recomputeMeals(tx: Db, bill: BillContext, affected: ReadonlySet<string>, driver?: Driver): Promise<void> {
  if (affected.size === 0) return;
  // One after another: a transaction is one connection, which takes one query at a time.
  const items = await itemsOf(tx, bill.billId);
  const claimRows = await tx.select({ itemId: billItemClaims.itemId, billPersonId: billItemClaims.billPersonId })
    .from(billItemClaims).innerJoin(billItems, eq(billItems.id, billItemClaims.itemId)).where(eq(billItems.billId, bill.billId));
  const people = await loadOpenPeople(tx, bill.eventId, bill.billId);
  // Rows in bill order, which settles whose spare sen it is.
  const listed = people.filter(person => person.rowId !== null);
  const holders = new Map<string, Set<string>>();
  for (const claim of claimRows) holders.set(claim.itemId, (holders.get(claim.itemId) ?? new Set()).add(claim.billPersonId));
  const claims = new Map(items.map(item => [item.id, listed.map(person => person.rowId!).filter(rowId => holders.get(item.id)?.has(rowId))]));
  const meals = mealsFromItems(items.map(item => ({ id: item.id, amountMinor: item.amountMinor })), claims);
  const ticked = new Set(claimRows.map(claim => claim.billPersonId));
  const [organiser] = await tx.select({ id: participants.id }).from(participants).where(and(eq(participants.eventId, bill.eventId), eq(participants.role, 'host')));

  for (const person of listed.filter(listedPerson => affected.has(listedPerson.rowId!))) {
    const rowId = person.rowId!;
    // Someone marked off has no ticks and nothing to work out.
    if (person.status === 'not_on_bill') continue;
    if (!ticked.has(rowId)) {
      if (person.isGuest) {
        await tx.update(billPeople).set({ mealSen: null, status: 'not_entered', note: null, decidedByParticipantId: null, updatedAt: new Date() }).where(eq(billPeople.id, rowId));
      } else {
        await tx.delete(billPeople).where(eq(billPeople.id, rowId));
      }
      continue;
    }
    const meal = meals.get(rowId) ?? 0;
    // The same amount, already waiting or approved: nothing to ask of anyone again.
    if (meal === person.mealSen && (person.status === 'waiting' || person.status === 'approved')) continue;

    const runsTheBill = !person.isGuest && (person.participantId === bill.payerParticipantId || person.participantId === organiser?.id);
    const driven = driver?.rowId === rowId ? driver.by : null;
    let status: 'waiting' | 'approved' | 'sent_back';
    if (runsTheBill) status = 'approved';
    else if (driven === 'self') status = 'waiting';
    else if (driven === 'manager') status = person.isGuest ? 'waiting' : 'approved';
    else status = person.status === 'sent_back' ? 'sent_back' : 'waiting';

    await tx.update(billPeople).set({
      mealSen: meal,
      status,
      // A meal written by someone resubmits it: a sent-back note goes. A meal that only follows others keeps what it had.
      ...(driven ? { note: null } : {}),
      ...(driven ? { enteredByParticipantId: bill.actorParticipantId } : {}),
      ...(status === 'approved'
        ? { decidedByParticipantId: runsTheBill && driven !== 'manager' ? person.participantId : bill.actorParticipantId }
        : status === 'waiting' ? { decidedByParticipantId: null } : {}),
      updatedAt: new Date(),
    }).where(eq(billPeople.id, rowId));
  }
}
