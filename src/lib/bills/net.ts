import { and, eq, gt, ne, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../db/client';
import { billPeople, billShares, bills, participants, user } from '../db/schema';
import type { SessionUser } from '../session';
import { inEventsOf } from './access';

/**
 * Netting what people owe each other (review #21). Two people who each owe the other something, on different bills or in
 * different events, can pay the difference once instead of paying both ways. This only shows that: every share is still paid
 * on its own bill, so nobody's record changes. A debt that runs only one way has nothing to net, and one that runs both ways
 * is shown here as the difference. It is not the "fewest payments" across a whole group: that would send money to people
 * who aren't owed it by the person paying, and the bills have no place to say so.
 */

/** `from` owes `to` this much. The keys tell people apart: an account, or a row for someone who isn't on Kabooom. */
export interface Owing { fromKey: string; fromName: string; toKey: string; toName: string; amountSen: number }

/** Two people who owe each other, set against each other. */
export interface Netted {
  fromKey: string;
  fromName: string;
  toKey: string;
  toName: string;
  /** What `from` still owes `to` once what `to` owes them is taken off; 0 when they are square. */
  netSen: number;
  /** The two amounts that were set against each other: what `from` owes `to`, and what `to` owes `from`. */
  owesSen: number;
  owedSen: number;
}

/**
 * Sets each pair's debts against each other. Only pairs who owe each other both ways are returned, once each, with the larger
 * debtor as `from` (the one whose key sorts first, when they are square). Largest difference first.
 */
export function netBetweenPeople(owing: readonly Owing[]): Netted[] {
  const names = new Map<string, string>();
  const owes = new Map<string, number>();
  for (const debt of owing) {
    names.set(debt.fromKey, debt.fromName);
    names.set(debt.toKey, debt.toName);
    const key = `${debt.fromKey}>${debt.toKey}`;
    owes.set(key, (owes.get(key) ?? 0) + debt.amountSen);
  }
  const netted: Netted[] = [];
  for (const [key, amount] of owes) {
    const [from, to] = key.split('>');
    const back = owes.get(`${to}>${from}`);
    if (back === undefined) continue;
    // Each pair is told once, from the side that owes more.
    if (amount < back || (amount === back && from > to)) continue;
    netted.push({ fromKey: from, fromName: names.get(from)!, toKey: to, toName: names.get(to)!, netSen: amount - back, owesSen: amount, owedSen: back });
  }
  return netted.sort((a, b) => b.netSen - a.netSen || a.fromName.localeCompare(b.fromName) || a.toName.localeCompare(b.toName));
}

/** The key for a person on Kabooom across events. */
export const userKey = (userId: string) => `user:${userId}`;

/**
 * Who the actor owes and is owed by, across every event, where it runs both ways: the same people on different bills, or in
 * different events. People who aren't on Kabooom have no account to tell them apart by, and are left out. Reads only.
 */
export async function listNetBalances(db: Db, actor: SessionUser): Promise<Netted[]> {
  const payer = alias(participants, 'payer_p');
  const debtor = alias(participants, 'debtor_p');
  const payerAccount = alias(user, 'payer_u');
  const debtorAccount = alias(user, 'debtor_u');
  const rows = await db.select({
    amountSen: billShares.amountSen, payerId: payer.userId, payerName: payerAccount.name, debtorId: debtor.userId, debtorName: debtorAccount.name,
  })
    .from(billShares)
    .innerJoin(bills, eq(bills.id, billShares.billId))
    .innerJoin(billPeople, eq(billPeople.id, billShares.billPersonId))
    .innerJoin(payer, eq(payer.id, bills.payerParticipantId))
    .innerJoin(payerAccount, eq(payerAccount.id, payer.userId))
    // A person on Kabooom has a place in the event; someone who isn't has none, so the join leaves them out.
    .innerJoin(debtor, eq(debtor.id, billPeople.participantId))
    .innerJoin(debtorAccount, eq(debtorAccount.id, debtor.userId))
    .where(and(
      inEventsOf(actor), ne(billShares.paymentStatus, 'paid'), gt(billShares.amountSen, 0),
      or(eq(payer.userId, actor.id), eq(debtor.userId, actor.id)),
    ));
  const owing = rows.filter(row => row.payerId !== null && row.debtorId !== null && row.payerId !== row.debtorId).map(row => ({
    fromKey: userKey(row.debtorId!), fromName: row.debtorName, toKey: userKey(row.payerId!), toName: row.payerName, amountSen: row.amountSen,
  }));
  return netBetweenPeople(owing);
}
