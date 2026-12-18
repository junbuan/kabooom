import { eq, inArray } from 'drizzle-orm';
import { recordActivity, type ActivityDetails, type ActivityKind } from '../activity';
import type { Db } from '../db/client';
import { bills, events, participants, user } from '../db/schema';
import { RINGGIT } from '../currency';
import { notFound } from '../errors';
import type { SessionUser } from '../session';

/** Writing a bill's Activity lines (spec §6.6), with the bill's, event's and payer's names filled in. */

export interface BillFacts {
  billDescription: string;
  /** The bill's currency code, `'MYR'` for ringgit. */
  currency: string;
  eventTitle: string;
  /** The event's organiser. */
  hostUserId: string;
  /** The payer's account; null only if it has gone. */
  payerUserId: string | null;
  payerName: string;
}

/** What every line about a bill needs to say, read inside the bill's transaction. */
export async function billFacts(tx: Db, billId: string): Promise<BillFacts> {
  const [row] = await tx.select({
    billDescription: bills.description, currency: bills.currency, eventTitle: events.title, hostUserId: events.hostId,
    payerUserId: participants.userId, payerName: user.name,
  })
    .from(bills)
    .innerJoin(events, eq(events.id, bills.eventId))
    .innerJoin(participants, eq(participants.id, bills.payerParticipantId))
    .leftJoin(user, eq(user.id, participants.userId))
    .where(eq(bills.id, billId));
  if (!row) throw notFound();
  return { ...row, payerName: row.payerName ?? '' };
}

/** The accounts behind some people in an event, by participant id. Invitations nobody has taken are left out. */
export async function accountsOf(tx: Db, participantIds: string[]): Promise<Map<string, { userId: string; name: string }>> {
  if (participantIds.length === 0) return new Map();
  const rows = await tx.select({ participantId: participants.id, userId: user.id, name: user.name })
    .from(participants)
    .innerJoin(user, eq(user.id, participants.userId))
    .where(inArray(participants.id, participantIds));
  return new Map(rows.map(row => [row.participantId, { userId: row.userId, name: row.name }]));
}

/** Who a line is about: a member (with their account) or someone not on Kabooom (by name only). */
export async function subjectOf(tx: Db, person: { participantId?: string | null; name: string }): Promise<Pick<ActivityDetails, 'subjectUserId' | 'subjectName'>> {
  if (!person.participantId) return { subjectUserId: null, subjectName: person.name };
  const account = (await accountsOf(tx, [person.participantId])).get(person.participantId);
  return { subjectUserId: account?.userId ?? null, subjectName: account?.name ?? person.name };
}

/**
 * Records one line about a bill. `to` picks the recipients from the facts (the organiser, the payer, a
 * subject); the actor always gets it. Names of the bill, event, payer and actor are filled in. Returns the facts it used.
 */
export async function recordBillActivity(
  tx: Db,
  actor: SessionUser,
  bill: { billId: string; eventId: string },
  kind: ActivityKind,
  details: ActivityDetails,
  to: (facts: BillFacts) => (string | null | undefined)[],
  opts: { facts?: BillFacts; perRecipient?: Record<string, Partial<ActivityDetails>> } = {},
): Promise<BillFacts> {
  const facts = opts.facts ?? await billFacts(tx, bill.billId);
  await recordActivity(tx, {
    kind,
    eventId: bill.eventId,
    billId: bill.billId,
    actorUserId: actor.id,
    details: {
      actorName: actor.name, eventTitle: facts.eventTitle, billDescription: facts.billDescription,
      payerName: facts.payerName, payerUserId: facts.payerUserId,
      // Only another currency is written, so a ringgit bill's lines stay exactly as they were.
      ...(facts.currency === RINGGIT ? {} : { currency: facts.currency }), ...details,
    },
    to: [actor.id, ...to(facts)],
    perRecipient: opts.perRecipient,
  });
  return facts;
}
