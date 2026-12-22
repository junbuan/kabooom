import { and, asc, count, desc, eq, gt, inArray, isNotNull } from 'drizzle-orm';
import type { ActivityDetails } from '../activity';
import type { Db } from '../db/client';
import { billPeople, billPhotos, bills, events, participants } from '../db/schema';
import { conflict, forbidden, limitExceeded, notFound, validation } from '../errors';
import { currencyOf, formatMinor, isSupportedCurrency, MAX_FOREIGN_MINOR, parseMinor, parseMinorSum, RINGGIT, scaleSen } from '../currency';
import { PHOTO_REFUSED, RINGGIT_REQUIRED, TOTAL_TOO_LARGE_FOR_RINGGIT, TOTAL_TOO_SMALL_FOR_RINGGIT } from '../messages';
import { requireMember } from '../events';
import { newId } from '../ids';
import { formatAmount, MAX_TOTAL_SEN, parseAmount } from '../money';
import type { Notice } from '../notify';
import { MAX_PHOTO_BYTES, sniffImageType, type PhotoType } from '../receipts/photo';
import type { SessionUser } from '../session';
import { memberName, mustManage, parsePersonKey, withBillLock, type BillContext } from './access';
import { hasItems, itemsTotal, ITEMISED, recomputeMeals, releaseTicks } from './item-store';
import { billFacts, recordBillActivity, subjectOf } from './log';

/**
 * Bills while they're open: adding and editing them, entering meals, approving, sending back, and who is
 * on the bill (spec §6.1–6.5, §6.8, §11). Closing and settling up are in settle.ts.
 */

export const MAX_BILLS = 50;
export const MAX_GUESTS = 10;
const DESCRIPTION_MAX = 80;
const GUEST_NAME_MAX = 50;
const NOTE_MAX = 120;
const SPLIT_MODES = ['by_meal', 'equal'] as const;

export interface BillInput {
  description: string;
  /** As typed, like "275.50" or "RM 1,234.50"; in the bill's currency when it has another. */
  total: string;
  /** The bill's currency code. Ringgit (`'MYR'`) when left out. */
  currency?: string;
  /**
   * The ringgit amount for a bill in another currency, as typed ("267.30"): what everyone settles in. A ringgit bill
   * ignores it. The forms fill it from today's rate when it was left empty.
   */
  ringgit?: string;
  splitMode: 'by_meal' | 'equal';
  /**
   * The receipt's service charge and tax as typed, in the bill's currency ("25.00"); blank or left out for none. They are
   * part of the total, and let the bill say how each share comes about.
   */
  service?: string;
  tax?: string;
  /** Who paid. The person adding the bill unless the organiser names another member. */
  payerParticipantId?: string;
  photo?: Uint8Array | null;
}

type Fields = Record<string, string>;
type BillPersonRow = typeof billPeople.$inferSelect;

export const NOT_ON_BILL = "You're marked as not on this bill.";

function checkDescription(text: string, fields: Fields): string {
  const description = text.trim();
  if (description === '') fields.description = 'Say what the bill was for.';
  else if (description.length > DESCRIPTION_MAX) fields.description = 'Keep it to 80 characters or fewer.';
  return description;
}

const WHOLE_NUMBER_TOTAL = 'Enter the total as a whole number, like 1,000.';
const MORE_THAN_RINGGIT = `That's more than ${formatMinor(MAX_TOTAL_SEN, RINGGIT)}.`;

/** A total typed in `currency`, in that currency's smallest unit. The caller has checked the currency is supported. */
function checkTotal(text: string, currency: string, fields: Fields): number {
  const minor = parseMinor(text, currency);
  const max = currency === RINGGIT ? MAX_TOTAL_SEN : MAX_FOREIGN_MINOR;
  if (minor === null || minor < 1) {
    fields.total = currency === RINGGIT ? 'Enter the total, like 275.50.' : currencyOf(currency)!.decimals === 0 ? WHOLE_NUMBER_TOTAL : 'Enter the total, like 54.50.';
  } else if (minor > max) {
    fields.total = `That's more than ${formatMinor(max, currency)}.`;
  }
  return minor ?? 0;
}

/** The ringgit amount of a bill in another currency, in sen. Blank is its own message: it is what the rate fills in. */
function checkRinggit(text: string, fields: Fields): number {
  if (text.trim() === '') {
    fields.ringgit = RINGGIT_REQUIRED;
    return 0;
  }
  const sen = parseAmount(text);
  if (sen === null || sen < 1) fields.ringgit = 'Enter the amount in ringgit, like 267.30.';
  else if (sen > MAX_TOTAL_SEN) fields.ringgit = MORE_THAN_RINGGIT;
  return sen ?? 0;
}

/**
 * A bill's money as the form gives it: its currency, the ringgit amount everyone settles in, and the total in the
 * currency (null for ringgit). With `ringgitRequired` false, a blank ringgit amount is left for the caller to fill in
 * from the rate; one that is typed is still checked.
 */
function checkMoney(input: { total: string; currency?: string; ringgit?: string }, fields: Fields, ringgitRequired: boolean): { currency: string; totalSen: number; foreignTotal: number | null } {
  const currency = input.currency ?? RINGGIT;
  if (!isSupportedCurrency(currency)) {
    fields.currency = 'Choose a currency.';
    return { currency, totalSen: 0, foreignTotal: null };
  }
  const total = checkTotal(input.total, currency, fields);
  if (currency === RINGGIT) return { currency, totalSen: total, foreignTotal: null };
  const typed = input.ringgit ?? '';
  return { currency, totalSen: typed.trim() === '' && !ringgitRequired ? 0 : checkRinggit(typed, fields), foreignTotal: total };
}

/** The most the form takes for what a box is called, in a message. */
const EXTRA_NAME = { service: 'service charge', tax: 'tax' } as const;

/** A service charge or tax typed in `currency`, in its smallest unit; null for none (blank or zero). */
function checkExtra(text: string | undefined, which: 'service' | 'tax', currency: string, fields: Fields): number | null {
  if (text === undefined || text.trim() === '') return null;
  const minor = parseMinor(text, currency);
  if (minor === null) {
    fields[which] = currencyOf(currency)!.decimals === 0 ? `Enter the ${EXTRA_NAME[which]} as a whole number, like 100.` : `Enter the ${EXTRA_NAME[which]}, like ${which === 'service' ? '25.00' : '15.00'}.`;
    return null;
  }
  return minor === 0 ? null : minor;
}

/** What the service charge and tax come to may not pass the total: it is part of it. */
function checkExtrasWithin(service: number | null, tax: number | null, ownTotal: number, currency: string, fields: Fields): void {
  if ((service ?? 0) + (tax ?? 0) <= ownTotal || fields.service || fields.tax) return;
  fields[tax === null ? 'service' : 'tax'] = `The service charge and tax come to ${formatMinor((service ?? 0) + (tax ?? 0), currency)}, more than the total.`;
}

function checkSplitMode(mode: string, fields: Fields): void {
  if (!(SPLIT_MODES as readonly string[]).includes(mode)) fields.splitMode = 'Choose how to split the bill.';
}

/** A photo is kept only when its bytes really are an image, and it is stored as the type they show. */
function checkPhoto(bytes: Uint8Array, fields: Fields): { contentType: PhotoType; data: Buffer; sizeBytes: number } | null {
  const contentType = sniffImageType(bytes);
  if (!contentType || bytes.length > MAX_PHOTO_BYTES) {
    fields.photo = PHOTO_REFUSED;
    return null;
  }
  return { contentType, data: Buffer.from(bytes), sizeBytes: bytes.length };
}

/**
 * A meal typed in the bill's currency, in its smallest unit, and no more than the bill's total in that currency. It may be typed
 * as a sum of what someone had, "18.90 + 6.50" (quick wins); the total and the other amounts on a bill are single amounts.
 */
function checkMeal(text: string, ownTotal: number, currency: string, fields: Fields): number {
  const minor = parseMinorSum(text, currency);
  if (minor === null) fields.meal = currencyOf(currency)!.decimals === 0 ? 'Enter an amount, like 1,000.' : 'Enter an amount, like 12.50.';
  else if (minor > ownTotal) fields.meal = "That's more than the whole bill.";
  return minor ?? 0;
}

/**
 * The checks on a bill's own fields, which don't depend on anything stored. The add and edit forms run
 * them too, so each message can show beside its field; the rules always check again.
 */
export function checkBillFields(
  input: { description: string; total: string; splitMode: string; photo: Uint8Array | null; currency?: string; ringgit?: string; service?: string; tax?: string },
  opts: { ringgitRequired?: boolean } = {},
): Record<string, string> {
  const fields: Fields = {};
  checkDescription(input.description, fields);
  const money = checkMoney(input, fields, opts.ringgitRequired ?? true);
  if (isSupportedCurrency(money.currency)) {
    const service = checkExtra(input.service, 'service', money.currency, fields);
    const tax = checkExtra(input.tax, 'tax', money.currency, fields);
    // Only once the total itself is fine: otherwise there is nothing to compare with.
    if (!fields.total) checkExtrasWithin(service, tax, money.foreignTotal ?? money.totalSen, money.currency, fields);
  }
  checkSplitMode(input.splitMode, fields);
  if (input.photo?.length) checkPhoto(input.photo, fields);
  return fields;
}

function settled(fields: Fields): void {
  if (Object.keys(fields).length > 0) throw validation(fields);
}

export function mustBeOpen(bill: BillContext): void {
  if (bill.status !== 'open') throw conflict('This bill is closed.');
}

export function mustSplitByMeal(bill: BillContext): void {
  if (bill.splitMode !== 'by_meal') throw conflict('This bill is split equally.');
}

async function savePhoto(tx: Db, billId: string, photo: { contentType: PhotoType; data: Buffer; sizeBytes: number }): Promise<void> {
  await tx.insert(billPhotos).values({ billId, ...photo })
    .onConflictDoUpdate({ target: billPhotos.billId, set: { ...photo, createdAt: new Date() } });
}

/** Adds a bill to an event. Any member may; the payer is the person adding it unless the organiser names someone. */
export async function addBill(db: Db, actor: SessionUser, eventId: string, input: BillInput): Promise<{ id: string }> {
  return db.transaction(async tx => {
    const me = await requireMember(tx, actor, eventId);
    const fields: Fields = {};
    const description = checkDescription(input.description, fields);
    const { currency, totalSen, foreignTotal } = checkMoney(input, fields, true);
    const serviceMinor = isSupportedCurrency(currency) ? checkExtra(input.service, 'service', currency, fields) : null;
    const taxMinor = isSupportedCurrency(currency) ? checkExtra(input.tax, 'tax', currency, fields) : null;
    if (!fields.total && isSupportedCurrency(currency)) checkExtrasWithin(serviceMinor, taxMinor, foreignTotal ?? totalSen, currency, fields);
    checkSplitMode(input.splitMode, fields);
    const photo = input.photo?.length ? checkPhoto(input.photo, fields) : null;
    settled(fields);

    let payer = me.participantId;
    if (input.payerParticipantId && input.payerParticipantId !== me.participantId) {
      if (!me.isOrganiser) throw forbidden();
      await memberName(tx, eventId, input.payerParticipantId, 'going');
      payer = input.payerParticipantId;
    }

    // Counted while holding the event's row, so two bills added at the same moment can't both slip past the limit. The row
    // is held "for no key update", not "for update": that still keeps out another bill being added, but not a row that only
    // points at the event. Someone answering holds their own row, then writes an Activity line naming the event; with
    // "for update" here, that line would wait for this while the bill below waits for their row (it names them as its
    // payer and creator), and Postgres would end one of the two with "deadlock detected".
    await tx.select({ id: events.id }).from(events).where(eq(events.id, eventId)).for('no key update');
    const [{ n }] = await tx.select({ n: count() }).from(bills).where(eq(bills.eventId, eventId));
    if (n >= MAX_BILLS) throw limitExceeded('An event can have 50 bills at most.');

    const id = newId();
    await tx.insert(bills).values({
      id, eventId, payerParticipantId: payer, createdByParticipantId: me.participantId, description, totalSen, currency, foreignTotal, serviceMinor, taxMinor, splitMode: input.splitMode,
    });
    if (photo) await savePhoto(tx, id, photo);
    await recordBillActivity(tx, actor, { billId: id, eventId }, 'bill_added', { amountSen: totalSen, ...(foreignTotal === null ? {} : { foreignAmount: foreignTotal }) }, facts => [facts.hostUserId]);
    return { id };
  });
}

/** The row of a member on this bill, if they have one yet. A member with no row is "Not entered". */
async function memberRow(tx: Db, bill: BillContext, participantId: string): Promise<BillPersonRow | undefined> {
  const [row] = await tx.select().from(billPeople).where(and(eq(billPeople.billId, bill.billId), eq(billPeople.participantId, participantId)));
  return row;
}

export type Person =
  | { kind: 'member'; participantId: string; name: string; row: BillPersonRow | undefined }
  | { kind: 'guest'; name: string; row: BillPersonRow };

/** Who a person key names on this bill. Anyone not on it (or in another event) is not_found. */
export async function personOf(tx: Db, bill: BillContext, key: string): Promise<Person> {
  const { kind, id } = parsePersonKey(key);
  if (kind === 'member') {
    const name = await memberName(tx, bill.eventId, id);
    return { kind, participantId: id, name, row: await memberRow(tx, bill, id) };
  }
  const [row] = await tx.select().from(billPeople)
    .where(and(eq(billPeople.id, id), eq(billPeople.billId, bill.billId), isNotNull(billPeople.guestName)));
  if (!row) throw notFound();
  return { kind, name: row.guestName!, row };
}

/** How a split is written in an edit's Activity line. */
const SPLIT_TEXT = { by_meal: 'by what each person ate', equal: 'equally' } as const;

/** Who an Activity line about this person is about. */
const subjectOfPerson = (tx: Db, person: Person) =>
  subjectOf(tx, { participantId: person.kind === 'member' ? person.participantId : null, name: person.name });

/** Whether a member answered Going. */
export async function isGoing(tx: Db, participantId: string): Promise<boolean> {
  const [row] = await tx.select({ answer: participants.answer }).from(participants).where(eq(participants.id, participantId));
  return row?.answer === 'going';
}

type MemberEntry = Pick<BillPersonRow, 'mealSen' | 'status' | 'note' | 'enteredByParticipantId' | 'decidedByParticipantId'>;

/** Writes a member's entry, creating their row on the first one. The bill is locked, so nobody else is writing it. */
async function saveMemberEntry(tx: Db, bill: BillContext, participantId: string, row: BillPersonRow | undefined, entry: MemberEntry): Promise<void> {
  if (row) await tx.update(billPeople).set({ ...entry, updatedAt: new Date() }).where(eq(billPeople.id, row.id));
  else await tx.insert(billPeople).values({ id: newId(), billId: bill.billId, participantId, ...entry });
}

/**
 * Changes an open bill's details. Entries and approvals stay; the total can't drop below any meal (spec §6.8).
 *
 * On a bill in another currency the total is read in that currency, and the ringgit amount follows it: a ringgit
 * amount typed with the edit wins, unless it is just the old one sent back unchanged beside a new total, which means
 * "scale it" (at the bill's own rate, so the rate never has to be looked up again). A currency can't be changed.
 */
export async function updateBill(
  db: Db,
  actor: SessionUser,
  billId: string,
  changes: Partial<BillInput> & { removePhoto?: boolean },
): Promise<void> {
  await withBillLock(db, actor, billId, async (tx, bill) => {
    mustManage(bill);
    mustBeOpen(bill);
    const fields: Fields = {};
    const foreign = bill.currency !== RINGGIT;
    if (foreign && changes.currency !== undefined && changes.currency !== bill.currency) {
      throw conflict("A bill's currency can't be changed. Delete it and add it again.");
    }
    const description = changes.description === undefined ? undefined : checkDescription(changes.description, fields);
    const newOwn = changes.total === undefined ? undefined : checkTotal(changes.total, bill.currency, fields);
    // Left out, a service charge or tax stays as it is; blank takes it off.
    const newService = changes.service === undefined ? undefined : checkExtra(changes.service, 'service', bill.currency, fields);
    const newTax = changes.tax === undefined ? undefined : checkExtra(changes.tax, 'tax', bill.currency, fields);
    const typedSen = foreign && changes.ringgit !== undefined ? checkRinggit(changes.ringgit, fields) : undefined;
    if (changes.splitMode !== undefined) checkSplitMode(changes.splitMode, fields);
    const photo = changes.photo?.length ? checkPhoto(changes.photo, fields) : null;
    settled(fields);

    const ownChanged = newOwn !== undefined && newOwn !== bill.ownTotal;
    const service = newService === undefined ? bill.serviceMinor : newService;
    const tax = newTax === undefined ? bill.taxMinor : newTax;
    if (!fields.total) checkExtrasWithin(service, tax, newOwn ?? bill.ownTotal, bill.currency, fields);
    // The ringgit amount to store, when it moves.
    let totalSen: number | undefined;
    if (!foreign) totalSen = newOwn;
    else if (typedSen !== undefined && !(ownChanged && typedSen === bill.totalSen)) totalSen = typedSen;
    else if (ownChanged) totalSen = scaleSen(bill.totalSen, bill.foreignTotal!, newOwn!);
    if (foreign && ownChanged && totalSen! > MAX_TOTAL_SEN) fields.total = TOTAL_TOO_LARGE_FOR_RINGGIT;
    else if (foreign && totalSen !== undefined && totalSen < 1) fields.total = TOTAL_TOO_SMALL_FOR_RINGGIT;
    settled(fields);

    // Items belong to a by-meal bill: they come off first, so nothing is thrown away unseen (Spec §3.7).
    if (changes.splitMode !== undefined && changes.splitMode !== bill.splitMode && changes.splitMode !== 'by_meal' && await hasItems(tx, bill.billId)) {
      throw conflict('Stop splitting by item first, then change the split.');
    }
    const before = await billFacts(tx, bill.billId);
    let newPayer: Awaited<ReturnType<typeof subjectOf>> | undefined;
    if (changes.payerParticipantId !== undefined && changes.payerParticipantId !== bill.payerParticipantId) {
      const name = await memberName(tx, bill.eventId, changes.payerParticipantId, 'going');
      newPayer = await subjectOf(tx, { participantId: changes.payerParticipantId, name });
    }
    if (ownChanged) {
      // The items can't add up to more than the bill (Spec §3.7).
      const listedSum = await itemsTotal(tx, bill.billId);
      if (listedSum > newOwn!) throw validation({ total: `The items add up to ${formatMinor(listedSum, bill.currency)}, more than that. Change the items first.` });
      // Waiting and approved meals count; a sent-back one doesn't, which is why sending it back is the way out.
      const [largest] = await tx.select().from(billPeople)
        .where(and(eq(billPeople.billId, bill.billId), inArray(billPeople.status, ['waiting', 'approved']), gt(billPeople.mealSen, newOwn!)))
        .orderBy(desc(billPeople.mealSen), asc(billPeople.createdAt), asc(billPeople.id))
        .limit(1);
      if (largest) {
        const name = largest.guestName ?? await memberName(tx, bill.eventId, largest.participantId!);
        throw validation({ total: `${name}'s meal (${formatMinor(largest.mealSen!, bill.currency)}) is more than that. Send it back first.` });
      }
    }

    await tx.update(bills).set({
      ...(description === undefined ? {} : { description }),
      ...(totalSen === undefined ? {} : { totalSen }),
      ...(foreign && newOwn !== undefined ? { foreignTotal: newOwn } : {}),
      ...(newService === undefined ? {} : { serviceMinor: newService }),
      ...(newTax === undefined ? {} : { taxMinor: newTax }),
      ...(changes.splitMode === undefined ? {} : { splitMode: changes.splitMode }),
      ...(changes.payerParticipantId === undefined ? {} : { payerParticipantId: changes.payerParticipantId }),
      updatedAt: new Date(),
    }).where(eq(bills.id, bill.billId));
    const hadPhoto = (await tx.select({ billId: billPhotos.billId }).from(billPhotos).where(eq(billPhotos.billId, bill.billId))).length > 0;
    if (photo) await savePhoto(tx, bill.billId, photo);
    else if (changes.removePhoto) await tx.delete(billPhotos).where(eq(billPhotos.billId, bill.billId));

    // What changed, for the Activity of the person editing and the organiser (spec §6.6).
    const edits: NonNullable<ActivityDetails['changes']> = [];
    if (description !== undefined && description !== before.billDescription) edits.push({ field: 'description', from: before.billDescription, to: description });
    if (ownChanged) edits.push({ field: 'total', from: formatMinor(bill.ownTotal, bill.currency), to: formatMinor(newOwn!, bill.currency) });
    if (foreign && totalSen !== undefined && totalSen !== bill.totalSen) edits.push({ field: 'ringgit', from: formatAmount(bill.totalSen), to: formatAmount(totalSen) });
    if (service !== bill.serviceMinor) edits.push({ field: 'service', from: bill.serviceMinor === null ? 'none' : formatMinor(bill.serviceMinor, bill.currency), to: service === null ? 'none' : formatMinor(service, bill.currency) });
    if (tax !== bill.taxMinor) edits.push({ field: 'tax', from: bill.taxMinor === null ? 'none' : formatMinor(bill.taxMinor, bill.currency), to: tax === null ? 'none' : formatMinor(tax, bill.currency) });
    const splitMode = changes.splitMode as BillContext['splitMode'] | undefined;
    if (splitMode !== undefined && splitMode !== bill.splitMode) edits.push({ field: 'split', from: SPLIT_TEXT[bill.splitMode], to: SPLIT_TEXT[splitMode] });
    if (newPayer) edits.push({ field: 'payer', from: before.payerName, to: newPayer.subjectName, fromUserId: before.payerUserId, toUserId: newPayer.subjectUserId });
    if (photo) edits.push({ field: 'photo', to: hadPhoto ? 'replaced' : 'added' });
    else if (changes.removePhoto && hadPhoto) edits.push({ field: 'photo', to: 'removed' });
    if (edits.length > 0) await recordBillActivity(tx, actor, bill, 'bill_edited', { changes: edits }, facts => [facts.hostUserId]);
  });
}

/** Deletes an open bill with its entries and photo. */
export async function deleteBill(db: Db, actor: SessionUser, billId: string): Promise<{ eventId: string }> {
  return withBillLock(db, actor, billId, async (tx, bill) => {
    mustManage(bill);
    mustBeOpen(bill);
    // Written first, so it names the bill; the bill's lines then stay without it (spec §6.6).
    await recordBillActivity(tx, actor, bill, 'bill_deleted', {}, facts => [facts.hostUserId]);
    await tx.delete(bills).where(eq(bills.id, bill.billId));
    return { eventId: bill.eventId };
  });
}

/**
 * Enters or changes the actor's own meal. It waits for approval, unless the actor may approve on this bill
 * (the payer or the organiser), when it is approved at once. Saving the same amount again changes nothing.
 */
export async function enterMeal(db: Db, actor: SessionUser, billId: string, meal: string): Promise<void> {
  await withBillLock(db, actor, billId, async (tx, bill) => {
    mustBeOpen(bill);
    mustSplitByMeal(bill);
    // On a bill split by item the meal comes from the ticks (Spec §3.6).
    if (await hasItems(tx, bill.billId)) throw conflict(ITEMISED);
    const fields: Fields = {};
    const mealSen = checkMeal(meal, bill.ownTotal, bill.currency, fields);
    settled(fields);
    const row = await memberRow(tx, bill, bill.actorParticipantId);
    if (row?.status === 'not_on_bill') throw conflict(NOT_ON_BILL);
    if (row && row.mealSen === mealSen && (row.status === 'waiting' || row.status === 'approved')) return;
    const me = bill.actorParticipantId;
    await saveMemberEntry(tx, bill, me, row, {
      mealSen,
      status: bill.canManage ? 'approved' : 'waiting',
      note: null,
      enteredByParticipantId: me,
      decidedByParticipantId: bill.canManage ? me : null,
    });
    await recordBillActivity(tx, actor, bill, 'meal_entered', { amountSen: mealSen }, () => []);
  });
}

/** Takes back the actor's own meal: they're "Not entered" again. */
export async function clearMeal(db: Db, actor: SessionUser, billId: string): Promise<void> {
  await withBillLock(db, actor, billId, async (tx, bill) => {
    mustBeOpen(bill);
    mustSplitByMeal(bill);
    const row = await memberRow(tx, bill, bill.actorParticipantId);
    if (!row) return;
    if (row.status === 'not_on_bill') throw conflict(NOT_ON_BILL);
    // The ticks go with the entry, and what the others shared with them is worked out again (Spec §3.6).
    const others = await hasItems(tx, bill.billId) ? await releaseTicks(tx, row.id) : new Set<string>();
    await tx.delete(billPeople).where(eq(billPeople.id, row.id));
    await recomputeMeals(tx, bill, others);
  });
}

/** The payer or the organiser enters a member's meal for them. It is approved at once. */
export async function enterMealFor(db: Db, actor: SessionUser, billId: string, participantId: string, meal: string): Promise<void> {
  await withBillLock(db, actor, billId, async (tx, bill) => {
    mustManage(bill);
    mustBeOpen(bill);
    mustSplitByMeal(bill);
    if (await hasItems(tx, bill.billId)) throw conflict(ITEMISED);
    const name = await memberName(tx, bill.eventId, participantId);
    const fields: Fields = {};
    const mealSen = checkMeal(meal, bill.ownTotal, bill.currency, fields);
    settled(fields);
    const row = await memberRow(tx, bill, participantId);
    if (row?.status === 'not_on_bill') throw conflict(`${name} is marked as not on this bill. Put them back first.`);
    // Only someone the bill lists: Going, or already on it. A stale page can't put a Maybe member on (spec §6.2.4).
    if (!row && !(await isGoing(tx, participantId))) throw conflict(`${name} isn't going, so isn't on this bill.`);
    const me = bill.actorParticipantId;
    await saveMemberEntry(tx, bill, participantId, row, {
      mealSen, status: 'approved', note: null, enteredByParticipantId: me, decidedByParticipantId: me,
    });
    const subject = await subjectOf(tx, { participantId, name });
    await recordBillActivity(tx, actor, bill, 'meal_entered_for', { amountSen: mealSen, ...subject }, () => [subject.subjectUserId]);
  });
}

/**
 * The payer or the organiser enters the meal of someone not on Kabooom who was added without one: to an equal split, or to a bill
 * that was split by item. Without it a bill split by meal could never close. It waits for approval, as if they had been added with it.
 */
export async function enterGuestMeal(db: Db, actor: SessionUser, billId: string, personKey: string, meal: string): Promise<void> {
  await withBillLock(db, actor, billId, async (tx, bill) => {
    mustManage(bill);
    mustBeOpen(bill);
    mustSplitByMeal(bill);
    if (await hasItems(tx, bill.billId)) throw conflict(ITEMISED);
    const person = await personOf(tx, bill, personKey);
    if (person.kind !== 'guest') throw notFound();
    if (person.row.status === 'not_on_bill') throw conflict(`${person.name} is marked as not on this bill. Put them back first.`);
    const fields: Fields = {};
    const mealSen = checkMeal(meal, bill.ownTotal, bill.currency, fields);
    settled(fields);
    await tx.update(billPeople)
      .set({ mealSen, status: 'waiting', enteredByParticipantId: bill.actorParticipantId, decidedByParticipantId: null, updatedAt: new Date() })
      .where(eq(billPeople.id, person.row.id));
    await recordBillActivity(tx, actor, bill, 'meal_entered_for', { amountSen: mealSen, subjectName: person.name, subjectUserId: null }, () => []);
  });
}

/**
 * The payer or the organiser adds someone who isn't on Kabooom, with their meal. It waits for approval like
 * anyone else's, so the payer checks it before the bill closes (spec §6.1). Split equally nobody says what they ate, so it may be left out.
 */
export async function addGuest(db: Db, actor: SessionUser, billId: string, name: string, meal: string): Promise<void> {
  await withBillLock(db, actor, billId, async (tx, bill) => {
    mustManage(bill);
    mustBeOpen(bill);
    // On a bill split by item they are added with no meal, to be given their items (Spec §3.6).
    const itemised = await hasItems(tx, bill.billId);
    if (itemised && meal.trim() !== '') throw conflict(ITEMISED);
    const fields: Fields = {};
    const guestName = name.trim();
    if (guestName === '') fields.name = 'Enter their name.';
    else if (guestName.length > GUEST_NAME_MAX) fields.name = 'Keep it to 50 characters or fewer.';
    const mealSen = itemised || (bill.splitMode === 'equal' && meal.trim() === '') ? null : checkMeal(meal, bill.ownTotal, bill.currency, fields);
    settled(fields);
    const [{ n }] = await tx.select({ n: count() }).from(billPeople)
      .where(and(eq(billPeople.billId, bill.billId), isNotNull(billPeople.guestName)));
    if (n >= MAX_GUESTS) throw limitExceeded('A bill can have 10 people not on Kabooom at most.');
    const me = bill.actorParticipantId;
    await tx.insert(billPeople).values({
      id: newId(), billId: bill.billId, guestName, mealSen, status: mealSen === null ? 'not_entered' : 'waiting', enteredByParticipantId: me, decidedByParticipantId: null,
    });
    await recordBillActivity(tx, actor, bill, 'guest_added', { ...(mealSen === null ? {} : { amountSen: mealSen }), subjectName: guestName, subjectUserId: null }, () => []);
  });
}

/**
 * The entry a decision is about. It must still be waiting, at the amount the approver saw: anything else
 * means it changed underneath them (spec §11).
 */
async function waitingEntry(tx: Db, bill: BillContext, key: string, expectedMealSen: number): Promise<{ person: Person; row: BillPersonRow }> {
  const person = await personOf(tx, bill, key);
  if (person.row?.status !== 'waiting' || person.row.mealSen !== expectedMealSen) {
    throw conflict(`${person.name} changed this meal. Check it again.`);
  }
  return { person, row: person.row };
}

/** Approves a waiting meal, as long as it is still the amount the approver saw. */
export async function approveMeal(db: Db, actor: SessionUser, billId: string, personKey: string, expectedMealSen: number): Promise<void> {
  await withBillLock(db, actor, billId, async (tx, bill) => {
    mustManage(bill);
    mustBeOpen(bill);
    const { person, row } = await waitingEntry(tx, bill, personKey, expectedMealSen);
    await tx.update(billPeople)
      .set({ status: 'approved', note: null, decidedByParticipantId: bill.actorParticipantId, updatedAt: new Date() })
      .where(eq(billPeople.id, row.id));
    const subject = await subjectOfPerson(tx, person);
    await recordBillActivity(tx, actor, bill, 'meal_approved', { amountSen: expectedMealSen, ...subject }, () => [subject.subjectUserId]);
  });
}

/**
 * Approves every meal in `seen`, each as the approver saw it (review F3, suggestion 9). All or nothing: if any has changed
 * or has already been dealt with, the round is refused and nobody is approved, like approving one meal that changed. A meal
 * that came in after the page was shown isn't in `seen`, so it waits for its own look. Returns how many were approved.
 */
export async function approveAll(db: Db, actor: SessionUser, billId: string, seen: { personKey: string; mealSen: number }[]): Promise<number> {
  return withBillLock(db, actor, billId, async (tx, bill) => {
    mustManage(bill);
    mustBeOpen(bill);
    mustSplitByMeal(bill);
    // Each person once, in the order given.
    const each = new Map(seen.map(entry => [entry.personKey, entry.mealSen]));
    for (const [personKey, mealSen] of each) {
      const { person, row } = await waitingEntry(tx, bill, personKey, mealSen);
      await tx.update(billPeople)
        .set({ status: 'approved', note: null, decidedByParticipantId: bill.actorParticipantId, updatedAt: new Date() })
        .where(eq(billPeople.id, row.id));
      const subject = await subjectOfPerson(tx, person);
      await recordBillActivity(tx, actor, bill, 'meal_approved', { amountSen: mealSen, ...subject }, () => [subject.subjectUserId]);
    }
    return each.size;
  });
}

/** Returns a waiting meal to the person, with an optional note ("you also had the drink"). The person is added to `outbox`, to be emailed. */
export async function sendBack(
  db: Db, actor: SessionUser, billId: string, personKey: string, expectedMealSen: number, note: string, outbox?: Notice[],
): Promise<void> {
  await withBillLock(db, actor, billId, async (tx, bill) => {
    mustManage(bill);
    mustBeOpen(bill);
    const text = note.trim();
    if (text.length > NOTE_MAX) throw validation({ note: 'Keep the note to 120 characters or fewer.' });
    const { person, row } = await waitingEntry(tx, bill, personKey, expectedMealSen);
    await tx.update(billPeople)
      .set({ status: 'sent_back', note: text === '' ? null : text, decidedByParticipantId: bill.actorParticipantId, updatedAt: new Date() })
      .where(eq(billPeople.id, row.id));
    const subject = await subjectOfPerson(tx, person);
    const facts = await recordBillActivity(tx, actor, bill, 'meal_sent_back', { amountSen: expectedMealSen, note: text === '' ? null : text, ...subject }, () => [subject.subjectUserId]);
    if (subject.subjectUserId) {
      outbox?.push({
        kind: 'meal_sent_back', eventId: bill.eventId, billId: bill.billId, actorUserId: actor.id, actorName: actor.name, eventTitle: facts.eventTitle,
        billDescription: facts.billDescription, note: text === '' ? null : text, to: [subject.subjectUserId],
      });
    }
  });
}

/**
 * Marks someone as not on this bill: they pay nothing on it. A member's entry is dropped; a guest's meal is
 * kept, since nobody else can enter it again when they're put back.
 */
export async function markNotOnBill(db: Db, actor: SessionUser, billId: string, personKey: string): Promise<void> {
  await withBillLock(db, actor, billId, async (tx, bill) => {
    mustManage(bill);
    mustBeOpen(bill);
    const person = await personOf(tx, bill, personKey);
    if (person.row?.status === 'not_on_bill') return;
    const me = bill.actorParticipantId;
    // On a bill split by item their ticks go, and what they shared is worked out again for the others (Spec §3.8).
    const itemised = await hasItems(tx, bill.billId);
    const others = itemised && person.row ? await releaseTicks(tx, person.row.id) : new Set<string>();
    if (person.kind === 'guest') {
      await tx.update(billPeople)
        .set({ status: 'not_on_bill', ...(itemised ? { mealSen: null } : {}), decidedByParticipantId: me, updatedAt: new Date() })
        .where(eq(billPeople.id, person.row.id));
    } else {
      await saveMemberEntry(tx, bill, person.participantId, person.row, {
        mealSen: null, status: 'not_on_bill', note: null, enteredByParticipantId: null, decidedByParticipantId: me,
      });
    }
    await recomputeMeals(tx, bill, others);
    const subject = await subjectOfPerson(tx, person);
    await recordBillActivity(tx, actor, bill, 'removed_from_bill', subject, () => [subject.subjectUserId]);
  });
}

/** Puts someone back on the bill: a member as "Not entered", a guest waiting for approval with the meal they had. */
export async function putBack(db: Db, actor: SessionUser, billId: string, personKey: string): Promise<void> {
  await withBillLock(db, actor, billId, async (tx, bill) => {
    mustManage(bill);
    mustBeOpen(bill);
    const person = await personOf(tx, bill, personKey);
    if (person.row?.status !== 'not_on_bill') return;
    if (person.kind === 'guest') {
      await tx.update(billPeople)
        .set({ status: person.row.mealSen === null ? 'not_entered' : 'waiting', decidedByParticipantId: null, updatedAt: new Date() })
        .where(eq(billPeople.id, person.row.id));
    } else {
      await tx.delete(billPeople).where(eq(billPeople.id, person.row.id));
    }
    const subject = await subjectOfPerson(tx, person);
    await recordBillActivity(tx, actor, bill, 'put_back', subject, () => [subject.subjectUserId]);
  });
}
