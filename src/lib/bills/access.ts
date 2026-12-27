import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { bills, participants, user } from '../db/schema';
import { ownTotalOf } from '../currency';
import { forbidden, notFound } from '../errors';
import { requireMember } from '../events';
import type { SessionUser } from '../session';

/** A bill as a rule sees it once the bill is locked. */
export interface BillContext {
  billId: string;
  eventId: string;
  status: 'open' | 'closed';
  splitMode: 'by_meal' | 'equal';
  /** The bill's total in ringgit. */
  totalSen: number;
  /** The bill's currency, and its total in that currency (null for ringgit); `ownTotal` is that total, or `totalSen` for ringgit. */
  currency: string;
  foreignTotal: number | null;
  ownTotal: number;
  /** The receipt's service charge and tax in the bill's currency; null when it has none. */
  serviceMinor: number | null;
  taxMinor: number | null;
  payerParticipantId: string;
  actorParticipantId: string;
  actorIsOrganiser: boolean;
  /** The payer or the organiser: they approve meals and run the bill. */
  canManage: boolean;
}

/**
 * Runs `work` in one transaction that first locks the bill's row and then re-reads it, so closing,
 * reopening, paying and entering meals never interleave (spec §11). Anyone who hasn't joined the bill's
 * event gets not_found, as for a bill that doesn't exist.
 */
export async function withBillLock<T>(db: Db, actor: SessionUser, billId: string, work: (tx: Db, bill: BillContext) => Promise<T>): Promise<T> {
  return db.transaction(async tx => {
    const [bill] = await tx.select().from(bills).where(eq(bills.id, billId)).for('update');
    if (!bill) throw notFound();
    const me = await requireMember(tx, actor, bill.eventId);
    return work(tx, {
      billId: bill.id,
      eventId: bill.eventId,
      status: bill.status as BillContext['status'],
      splitMode: bill.splitMode as BillContext['splitMode'],
      totalSen: bill.totalSen,
      currency: bill.currency,
      foreignTotal: bill.foreignTotal,
      ownTotal: ownTotalOf(bill),
      serviceMinor: bill.serviceMinor,
      taxMinor: bill.taxMinor,
      payerParticipantId: bill.payerParticipantId,
      actorParticipantId: me.participantId,
      actorIsOrganiser: me.isOrganiser,
      canManage: me.isOrganiser || me.participantId === bill.payerParticipantId,
    });
  });
}

/**
 * Keeps a question about someone's bills to the events they have a place in, whatever they answered and even once they have left. It
 * changes no answer: everyone on a bill has a place in its event, its payer included, and so has the organiser. But it gives Postgres
 * somewhere to start, where it would otherwise read every bill on the site (tests/integration/busy-site.test.ts).
 *
 * The events are gathered into a list first. As one more table to join, they would cost more in planning than they save while the site
 * is small, and the bell asks this on every page.
 */
export const inEventsOf = (actor: SessionUser) =>
  sql`${bills.eventId} = any(array(select ${participants.eventId} from ${participants} where ${participants.userId} = ${actor.id}))`;

/**
 * People on a bill are named by keys: `member:<participant id>` for someone in the event, and
 * `guest:<bill_people id>` for someone not on Kabooom.
 */
export const memberKey = (participantId: string) => `member:${participantId}`;
export const guestKey = (billPersonId: string) => `guest:${billPersonId}`;

export function parsePersonKey(key: string): { kind: 'member' | 'guest'; id: string } {
  const colon = key.indexOf(':');
  const kind = key.slice(0, colon);
  const id = key.slice(colon + 1);
  if (colon < 0 || id === '' || (kind !== 'member' && kind !== 'guest')) throw notFound();
  return { kind, id };
}

/** Only the payer or the organiser runs a bill: approving, closing, settling up. */
export function mustManage(bill: BillContext): void {
  if (!bill.canManage) throw forbidden();
}

/**
 * The name of a member of `eventId`: anyone who answered, or with `going`, only someone Going, as a bill's payer must
 * be (spec §6.2.4). Anyone else (not invited, not answered, left the event, another event) is not_found.
 */
export async function memberName(db: Db, eventId: string, participantId: string, who: 'answered' | 'going' = 'answered'): Promise<string> {
  const [row] = await db.select({ name: user.name }).from(participants)
    .innerJoin(user, eq(user.id, participants.userId))
    .where(and(
      eq(participants.id, participantId), eq(participants.eventId, eventId), isNull(participants.leftAt),
      who === 'going' ? eq(participants.answer, 'going') : ne(participants.answer, 'invited'),
    ));
  if (!row) throw notFound();
  return row.name;
}
