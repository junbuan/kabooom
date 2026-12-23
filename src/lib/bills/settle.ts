import { and, eq, isNotNull } from 'drizzle-orm';
import type { ActivityDetails, ActivityKind } from '../activity';
import type { Db } from '../db/client';
import { billPeople, billShares, billSlips, bills } from '../db/schema';
import { conflict, forbidden, notFound, RuleError, validation } from '../errors';
import { listMembers } from '../events';
import { newId } from '../ids';
import { PHOTO_REFUSED } from '../messages';
import type { Notice } from '../notify';
import { MAX_PHOTO_BYTES, sniffImageType } from '../receipts/photo';
import type { SessionUser } from '../session';
import { memberKey, mustManage, parsePersonKey, withBillLock, type BillContext } from './access';
import { breakdownShares } from './breakdown';
import { closeBlockerText, sharePartsText } from './copy';
import { accountsOf, recordBillActivity, subjectOf } from './log';
import { closeBlockerOf, loadOpenPeople, someonePaid, type PaymentStatus } from './read';
import { splitByMeal, splitEqually } from './split';

/** Closing a bill, reopening it, and settling up (spec §6.6, §6.7, §7). */

const PAYMENT_CHANGED = 'This payment changed. Check it again.';

function mustBeClosed(bill: BillContext): void {
  if (bill.status !== 'closed') throw conflict('This bill is still open.');
}

/**
 * Closes a bill: re-checks that it may close, works out every share to the sen (spec §7) and stores them,
 * so later changes to the event never alter it. The payer's own share is paid from the start. Each person who owes is added
 * to `outbox`, to be emailed what they owe.
 */
export async function closeBill(db: Db, actor: SessionUser, billId: string, outbox?: Notice[]): Promise<void> {
  await withBillLock(db, actor, billId, async (tx, bill) => {
    mustManage(bill);
    if (bill.status !== 'open') throw conflict('This bill is closed.');
    const people = await loadOpenPeople(tx, bill.eventId, bill.billId);
    const { closeBlocker, peopleLeft } = closeBlockerOf(bill.splitMode, people);
    const blocked = closeBlockerText(closeBlocker, peopleLeft);
    if (blocked) throw conflict(blocked);

    // By meal, everyone left is approved; equally, everyone not marked off shares.
    const sharing = people.filter(person => person.status !== 'not_on_bill');
    const rowIds = new Map(sharing.map(person => [person.key, person.rowId ?? newId()]));
    // A member with no entry (equal split) gets a row to hold their share, all in one insert. It stays "Not entered",
    // so a bill reopened and switched to by-meal never shows anyone as approved who wasn't.
    const newRows = sharing.filter(person => !person.rowId)
      .map(person => ({ id: rowIds.get(person.key)!, billId: bill.billId, participantId: person.participantId, status: 'not_entered' }));
    if (newRows.length > 0) await tx.insert(billPeople).values(newRows);
    const amounts = bill.splitMode === 'by_meal'
      ? splitByMeal(bill.totalSen, sharing.map(person => ({ key: person.key, mealSen: person.mealSen ?? 0 })))
      : splitEqually(bill.totalSen, sharing.map(person => person.key));

    const now = new Date();
    await tx.insert(billShares).values(sharing.map(person => {
      const isPayer = person.participantId === bill.payerParticipantId;
      const amountSen = amounts.get(person.key)!;
      // The payer paid their share with the bill, and a share of RM 0.00 has nothing to pay: both start settled.
      const settled = isPayer || amountSen === 0;
      return {
        billPersonId: rowIds.get(person.key)!,
        billId: bill.billId,
        amountSen,
        paymentStatus: settled ? 'paid' : 'owed',
        paidAt: settled ? now : null,
        paidByParticipantId: isPayer ? bill.payerParticipantId : null,
      };
    }));
    await tx.update(bills).set({ status: 'closed', closedAt: now, updatedAt: now }).where(eq(bills.id, bill.billId));

    // Everyone with a share hears that it closed, each told what they owe (spec §6.6).
    const accounts = await accountsOf(tx, sharing.flatMap(person => (person.participantId ? [person.participantId] : [])));
    const owing = sharing.filter(person => person.participantId !== bill.payerParticipantId && amounts.get(person.key)! > 0);
    const perRecipient: Record<string, Partial<ActivityDetails>> = {};
    for (const person of owing) {
      const account = person.participantId ? accounts.get(person.participantId) : undefined;
      if (account) perRecipient[account.userId] = { yourShareSen: amounts.get(person.key)! };
    }
    const facts = await recordBillActivity(tx, actor, bill, 'bill_closed', {
      owingCount: owing.length,
      owingSen: owing.reduce((sum, person) => sum + amounts.get(person.key)!, 0),
    }, facts => [facts.hostUserId, facts.payerUserId, ...[...accounts.values()].map(account => account.userId)], { perRecipient });
    const amountsOwed = Object.fromEntries(Object.entries(perRecipient).map(([userId, details]) => [userId, details.yourShareSen!]));
    // How each one's share comes about, when the receipt's service charge or tax is known: said in their email too.
    const explained = breakdownShares(bill, sharing.map(person => ({ key: person.key, mealSen: person.mealSen, shareSen: amounts.get(person.key)! })));
    const breakdowns: Record<string, string> = {};
    for (const person of owing) {
      const account = person.participantId ? accounts.get(person.participantId) : undefined;
      const parts = explained.parts.get(person.key);
      if (account && parts) breakdowns[account.userId] = sharePartsText(parts, explained.leftover);
    }
    if (Object.keys(amountsOwed).length > 0) {
      outbox?.push({
        kind: 'bill_closed', eventId: bill.eventId, billId: bill.billId, actorUserId: actor.id, actorName: actor.name, eventTitle: facts.eventTitle,
        billDescription: facts.billDescription, payerName: facts.payerName, payerUserId: facts.payerUserId, to: Object.keys(amountsOwed), amounts: amountsOwed,
        ...(Object.keys(breakdowns).length > 0 ? { breakdowns } : {}),
      });
    }
  });
}

/** Reopens a closed bill and discards its shares, as long as nobody but the payer has paid yet. */
export async function reopenBill(db: Db, actor: SessionUser, billId: string): Promise<void> {
  await withBillLock(db, actor, billId, async (tx, bill) => {
    mustManage(bill);
    if (bill.status !== 'closed') throw conflict('This bill is already open.');
    const shares = await tx.select({ participantId: billPeople.participantId, paymentStatus: billShares.paymentStatus, amountSen: billShares.amountSen })
      .from(billShares)
      .innerJoin(billPeople, eq(billPeople.id, billShares.billPersonId))
      .where(eq(billShares.billId, bill.billId));
    if (someonePaid(shares, bill.payerParticipantId)) throw conflict("Someone has already paid, so this bill can't be reopened.");
    await tx.delete(billShares).where(eq(billShares.billId, bill.billId));
    await tx.update(bills).set({ status: 'open', closedAt: null, updatedAt: new Date() }).where(eq(bills.id, bill.billId));
    const accounts = await accountsOf(tx, shares.flatMap(share => (share.participantId ? [share.participantId] : [])));
    await recordBillActivity(tx, actor, bill, 'bill_reopened', {},
      facts => [facts.hostUserId, facts.payerUserId, ...[...accounts.values()].map(account => account.userId)]);
  });
}

type ShareState = { billPersonId: string; paymentStatus: PaymentStatus; amountSen: number; participantId: string | null; guestName: string | null };

/** Records a payment's Activity line (spec §6.6): to whoever did it, the person whose share it is, and the payer. */
async function recordPayment(tx: Db, actor: SessionUser, bill: BillContext, share: ShareState, kind: ActivityKind): Promise<void> {
  const subject = await subjectOf(tx, { participantId: share.participantId, name: share.guestName ?? '' });
  // The payer hears about every step on money owed to them, including the organiser's (spec §3: "for payments,
  // the payer"); when the payer did it, they get the one line as the actor.
  await recordBillActivity(tx, actor, bill, kind, { amountSen: share.amountSen, ...subject },
    facts => [subject.subjectUserId, facts.payerUserId]);
}

/** The share a person key names on this closed bill. Someone without one (marked off, joined later) is not_found. */
async function shareOf(tx: Db, bill: BillContext, key: string): Promise<ShareState> {
  const { kind, id } = parsePersonKey(key);
  const who = kind === 'member' ? eq(billPeople.participantId, id) : and(eq(billPeople.id, id), isNotNull(billPeople.guestName));
  const [share] = await tx.select({
    billPersonId: billShares.billPersonId,
    paymentStatus: billShares.paymentStatus,
    amountSen: billShares.amountSen,
    participantId: billPeople.participantId,
    guestName: billPeople.guestName,
  })
    .from(billPeople)
    .innerJoin(billShares, eq(billShares.billPersonId, billPeople.id))
    .where(and(eq(billPeople.billId, bill.billId), who));
  if (!share) throw notFound();
  return share as ShareState;
}

/** Moves a share from one payment status to the next; any other starting point means it changed meanwhile. */
async function moveShare(
  tx: Db,
  share: ShareState,
  from: PaymentStatus,
  changes: Partial<typeof billShares.$inferInsert> & { paymentStatus: PaymentStatus },
): Promise<void> {
  if (share.paymentStatus !== from) throw conflict(PAYMENT_CHANGED);
  await tx.update(billShares).set(changes).where(eq(billShares.billPersonId, share.billPersonId));
}

/** A transfer slip is kept only when its bytes really are an image, and it is stored as the type they show. */
function checkSlip(bytes: Uint8Array): { contentType: string; data: Buffer } {
  const contentType = sniffImageType(bytes);
  if (!contentType || bytes.length > MAX_PHOTO_BYTES) throw validation({ slip: PHOTO_REFUSED });
  return { contentType, data: Buffer.from(bytes) };
}

/**
 * "I've paid": the person who owes says they've paid their share, with a photo of the transfer slip if they have one (review
 * #21), for the payer to match against their bank. A slip that isn't a photo, or is too big, refuses the whole thing, so nobody
 * believes it went. The payer is added to `outbox`, to be emailed.
 */
export async function markIPaid(db: Db, actor: SessionUser, billId: string, outbox?: Notice[], slip?: Uint8Array | null): Promise<void> {
  const kept = slip && slip.length > 0 ? checkSlip(slip) : null;
  await withBillLock(db, actor, billId, async (tx, bill) => {
    mustBeClosed(bill);
    // Someone with no share on this bill (marked off, or joined later) has nothing to pay.
    const share = await shareOf(tx, bill, memberKey(bill.actorParticipantId)).catch((error: unknown) => {
      if (error instanceof RuleError && error.kind === 'not_found') throw forbidden();
      throw error;
    });
    await moveShare(tx, share, 'owed', { paymentStatus: 'says_paid', saysPaidAt: new Date() });
    // The newest slip is the one kept: a payment said again after a "Not yet" brings a new one.
    if (kept) {
      await tx.insert(billSlips).values({ billPersonId: share.billPersonId, billId: bill.billId, contentType: kept.contentType, data: kept.data })
        .onConflictDoUpdate({ target: billSlips.billPersonId, set: { contentType: kept.contentType, data: kept.data, createdAt: new Date() } });
    }
    const facts = await recordBillActivity(tx, actor, bill, 'said_paid', { amountSen: share.amountSen, subjectUserId: actor.id, subjectName: actor.name },
      facts => [facts.payerUserId]);
    if (facts.payerUserId) {
      outbox?.push({
        kind: 'said_paid', eventId: bill.eventId, billId: bill.billId, actorUserId: actor.id, actorName: actor.name, eventTitle: facts.eventTitle,
        billDescription: facts.billDescription, amountSen: share.amountSen, to: [facts.payerUserId],
      });
    }
  });
}

/** "Got it": the payer or the organiser confirms a payment someone said they made. */
export async function confirmPaid(db: Db, actor: SessionUser, billId: string, personKey: string): Promise<void> {
  await withBillLock(db, actor, billId, async (tx, bill) => {
    mustManage(bill);
    mustBeClosed(bill);
    const share = await shareOf(tx, bill, personKey);
    await moveShare(tx, share, 'says_paid', { paymentStatus: 'paid', paidAt: new Date(), paidByParticipantId: bill.actorParticipantId });
    // The payer has answered: the slip has done its job, and a bank slip isn't kept longer than it is wanted.
    await tx.delete(billSlips).where(eq(billSlips.billPersonId, share.billPersonId));
    await recordPayment(tx, actor, bill, share, 'payment_confirmed');
  });
}

/** "Mark paid": the payer or the organiser records a payment nobody has said they made, such as cash. */
export async function markPaid(db: Db, actor: SessionUser, billId: string, personKey: string): Promise<void> {
  await withBillLock(db, actor, billId, async (tx, bill) => {
    mustManage(bill);
    mustBeClosed(bill);
    const share = await shareOf(tx, bill, personKey);
    await moveShare(tx, share, 'owed', { paymentStatus: 'paid', paidAt: new Date(), paidByParticipantId: bill.actorParticipantId });
    await recordPayment(tx, actor, bill, share, 'marked_paid');
  });
}

/** "Not yet": the payer or the organiser hasn't received a payment someone said they made. */
export async function notYet(db: Db, actor: SessionUser, billId: string, personKey: string): Promise<void> {
  await withBillLock(db, actor, billId, async (tx, bill) => {
    mustManage(bill);
    mustBeClosed(bill);
    const share = await shareOf(tx, bill, personKey);
    await moveShare(tx, share, 'says_paid', { paymentStatus: 'owed', saysPaidAt: null });
    await tx.delete(billSlips).where(eq(billSlips.billPersonId, share.billPersonId));
    await recordPayment(tx, actor, bill, share, 'not_yet');
  });
}

/**
 * Undoes a Mark paid or Got it that was a mistake: the share is owed again, and the person can say they've
 * paid once more. The payer's own share, and a share of RM 0.00, were never paid by anyone, so they stay. So does one by or to
 * someone who has left: nobody leaves while money ties them to the event (membership.ts), and they couldn't open the bill to settle it.
 */
export async function undoPaid(db: Db, actor: SessionUser, billId: string, personKey: string): Promise<void> {
  await withBillLock(db, actor, billId, async (tx, bill) => {
    mustManage(bill);
    mustBeClosed(bill);
    const share = await shareOf(tx, bill, personKey);
    if (share.participantId === bill.payerParticipantId || share.amountSen === 0) throw conflict(PAYMENT_CHANGED);
    const both = [share.participantId, bill.payerParticipantId];
    const gone = (await listMembers(tx, bill.eventId, 'ever')).find(member => member.left && both.includes(member.participantId));
    if (gone) throw conflict(`${gone.name} has left this event, so this payment can't be undone.`);
    await moveShare(tx, share, 'paid', { paymentStatus: 'owed', paidAt: null, paidByParticipantId: null, saysPaidAt: null });
    await recordPayment(tx, actor, bill, share, 'payment_undone');
  });
}
