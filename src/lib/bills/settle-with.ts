import { and, asc, eq, gt, ne } from 'drizzle-orm';
import type { Db } from '../db/client';
import { billPeople, bills, billShares } from '../db/schema';
import { RuleError, forbidden } from '../errors';
import { requireMember } from '../events';
import type { Notice } from '../notify';
import type { SessionUser } from '../session';
import { memberKey } from './access';
import { confirmPaid, markIPaid, markPaid } from './settle';

/**
 * Settling with one person in one go (review suggestion 5): on the Bills page, "Settle with Aina" says "I've paid" for every bill
 * where Aina paid and you still owe, and the payer's "Got it" confirms everything someone said they paid, or marks what was paid
 * in cash. Each bill still moves through its own rule, one at a time, so what a person can do on one bill is exactly what they can
 * do across several; this only saves the tapping. A share that changed meanwhile is left as it is and not counted.
 */

export interface Settled { count: number; totalSen: number }

/** The closed bills of an event in which `debtorParticipantId` has a share in this payment state, with each share's amount, oldest first. */
async function sharesIn(db: Db, eventId: string, payerParticipantId: string, debtorParticipantId: string, status: 'owed' | 'says_paid') {
  return db.select({ billId: bills.id, description: bills.description, amountSen: billShares.amountSen }).from(billShares)
    .innerJoin(bills, eq(bills.id, billShares.billId))
    .innerJoin(billPeople, eq(billPeople.id, billShares.billPersonId))
    .where(and(
      eq(bills.eventId, eventId), eq(bills.status, 'closed'), eq(bills.payerParticipantId, payerParticipantId),
      eq(billPeople.participantId, debtorParticipantId), eq(billShares.paymentStatus, status), gt(billShares.amountSen, 0),
      ne(billPeople.participantId, bills.payerParticipantId),
    ))
    .orderBy(asc(bills.createdAt), asc(bills.id));
}

/** A rule that found the share changed meanwhile, or the bill gone: not an error for the rest. */
const isStale = (error: unknown) => error instanceof RuleError && (error.kind === 'conflict' || error.kind === 'not_found');

/**
 * "Settle with Aina": the actor says they've paid every share they still owe on Aina's closed bills in this event. The payer is
 * emailed once for all of them: the one email each bill would send, or a single one listing them.
 */
export async function settleAsDebtor(db: Db, actor: SessionUser, eventId: string, payerParticipantId: string, outbox?: Notice[]): Promise<Settled> {
  const me = await requireMember(db, actor, eventId);
  if (me.participantId === payerParticipantId) throw forbidden();
  const owed = await sharesIn(db, eventId, payerParticipantId, me.participantId, 'owed');
  const done: { description: string; amountSen: number }[] = [];
  const notices: Notice[] = [];
  for (const share of owed) {
    try {
      await markIPaid(db, actor, share.billId, notices);
      done.push({ description: share.description, amountSen: share.amountSen });
    } catch (error) {
      if (!isStale(error)) throw error;
    }
  }
  if (outbox && done.length > 0) {
    const first = notices[0];
    if (done.length === 1 || !first) {
      outbox.push(...notices);
    } else {
      // One email for the lot, to the payer the single ones would each have gone to.
      outbox.push({
        kind: 'said_paid_many', eventId, actorUserId: actor.id, actorName: actor.name, eventTitle: first.eventTitle, to: first.to,
        amountSen: done.reduce((sum, share) => sum + share.amountSen, 0), bills: done,
      });
    }
  }
  return { count: done.length, totalSen: done.reduce((sum, share) => sum + share.amountSen, 0) };
}

/**
 * The payer's side, for one person who owes them in this event: `confirm` is "Got it" for everything they said they paid, `mark` is
 * "Mark as paid" for what they owe and haven't said (cash, say). Only the payer: it is for the bills they paid.
 */
export async function settleAsPayer(db: Db, actor: SessionUser, eventId: string, debtorParticipantId: string, mode: 'confirm' | 'mark'): Promise<Settled> {
  const me = await requireMember(db, actor, eventId);
  if (me.participantId === debtorParticipantId) throw forbidden();
  const found = await sharesIn(db, eventId, me.participantId, debtorParticipantId, mode === 'confirm' ? 'says_paid' : 'owed');
  let count = 0;
  let totalSen = 0;
  for (const share of found) {
    try {
      if (mode === 'confirm') await confirmPaid(db, actor, share.billId, memberKey(debtorParticipantId));
      else await markPaid(db, actor, share.billId, memberKey(debtorParticipantId));
      count += 1;
      totalSen += share.amountSen;
    } catch (error) {
      if (!isStale(error)) throw error;
    }
  }
  return { count, totalSen };
}
