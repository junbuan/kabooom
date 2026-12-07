import { and, eq, isNotNull, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { recordActivity } from './activity';
import type { Db } from './db/client';
import { billPeople, billShares, bills, eventDateOptions, eventDateVotes, events, participants, user } from './db/schema';
import { startOfMalaysiaDay } from './datetime';
import { conflict, notFound } from './errors';
import { hasDateVote, requireMember, requireOrganiser } from './events';
import type { SessionUser } from './session';

/**
 * Leaving an event, being removed by the organiser, and being taken off it after saying Can't go once its date
 * has come. Nobody's debt may vanish this way (spec: money is never lost to a change of answer), so anyone who is
 * still on an open bill, or owes or is owed on a closed one, stays until it's settled.
 *
 * The person's row stays, marked with `leftAt` and why, so the bills they were on keep their names and shares. They
 * are no longer a member: the event, its bills and its lists no longer show for them.
 */

export type LeftReason = 'left' | 'removed' | 'auto';

const DAY_MS = 24 * 60 * 60 * 1000;
const CANT_LEAVE_ORGANISER = "You're organising this event, so you can't leave it. Delete it instead.";
const CANT_LEAVE_MONEY = "You're still on a bill here that isn't settled. Once it's all paid up, you can leave.";

/*
 * Every lock here is "for no key update", never "for update". The stronger one also stops anything that merely points at
 * the row, such as an Activity line naming the event or an entry on a bill naming the person; and one of those, running
 * in a bill's or a person's own transaction while this waits for that bill or person, leaves the two waiting on each
 * other. "No key update" still keeps out everything that changes the rows. The order is always the event, then the
 * person, then the event's bills.
 */

/**
 * Whether a person is tied to money in an event. On an open bill that is its payer; anyone with an entry, unless
 * they're marked "not on this bill"; and anyone Going who has no entry yet, since an open bill lists every member who
 * is Going (read.ts) and an equal split shares its total with them when it closes. On a closed bill it is owing, or
 * being owed, a share not yet confirmed as paid.
 */
async function holdsMoney(tx: Db, eventId: string, participantId: string, answer: string): Promise<boolean> {
  const [onOpenBill] = await tx.select({ id: bills.id }).from(bills)
    .leftJoin(billPeople, and(eq(billPeople.billId, bills.id), eq(billPeople.participantId, participantId)))
    .where(and(
      eq(bills.eventId, eventId), eq(bills.status, 'open'),
      or(
        eq(bills.payerParticipantId, participantId),
        and(isNotNull(billPeople.id), ne(billPeople.status, 'not_on_bill')),
        answer === 'going' ? isNull(billPeople.id) : undefined,
      ),
    ))
    .limit(1);
  if (onOpenBill) return true;
  const [unsettled] = await tx.select({ id: billShares.billPersonId }).from(billShares)
    .innerJoin(bills, eq(bills.id, billShares.billId))
    .innerJoin(billPeople, eq(billPeople.id, billShares.billPersonId))
    .where(and(
      eq(bills.eventId, eventId), ne(billShares.paymentStatus, 'paid'),
      or(eq(bills.payerParticipantId, participantId), eq(billPeople.participantId, participantId)),
    ))
    .limit(1);
  return unsettled !== undefined;
}

/**
 * Takes a member out, unless money ties them to the event: false then, and nothing changes. The person is held first, so
 * their answer can't change while it's read, and then the event's bills, so none can close (and create a new share for
 * them) while this runs. Their ticks on a date vote go too.
 */
async function depart(tx: Db, eventId: string, participantId: string, reason: LeftReason, now: Date): Promise<boolean> {
  const [person] = await tx.select({ answer: participants.answer }).from(participants).where(eq(participants.id, participantId)).for('no key update');
  if (!person) throw notFound();
  await tx.select({ id: bills.id }).from(bills).where(eq(bills.eventId, eventId)).for('no key update');
  if (await holdsMoney(tx, eventId, participantId, person.answer)) return false;
  await tx.update(participants).set({ leftAt: now, leftReason: reason }).where(eq(participants.id, participantId));
  await tx.delete(eventDateVotes).where(eq(eventDateVotes.participantId, participantId));
  return true;
}

/** Leaves an event. The organiser can't: they delete it instead. */
export async function leaveEvent(db: Db, actor: SessionUser, eventId: string, now = new Date()): Promise<void> {
  await db.transaction(async tx => {
    // The event's row first, like every rule that changes who is in it, so two changes never interleave.
    const [event] = await tx.select({ title: events.title, hostId: events.hostId }).from(events).where(eq(events.id, eventId)).for('no key update');
    if (!event) throw notFound();
    const me = await requireMember(tx, actor, eventId);
    if (me.isOrganiser) throw conflict(CANT_LEAVE_ORGANISER);
    if (!(await depart(tx, eventId, me.participantId, 'left', now))) throw conflict(CANT_LEAVE_MONEY);
    await recordActivity(tx, {
      kind: 'left_event', eventId, actorUserId: actor.id,
      details: { actorName: actor.name, eventTitle: event.title, subjectUserId: actor.id, subjectName: actor.name },
      to: [actor.id, event.hostId],
    }, now);
  });
}

/**
 * Removes a member from the event. Only the organiser may, and never themselves. Whoever is removed can't rejoin
 * through the invite link; the organiser can invite them again by email.
 */
export async function removeMember(db: Db, actor: SessionUser, eventId: string, participantId: string, now = new Date()): Promise<void> {
  await db.transaction(async tx => {
    const [event] = await tx.select({ title: events.title }).from(events).where(eq(events.id, eventId)).for('no key update');
    if (!event) throw notFound();
    await requireOrganiser(tx, actor, eventId);
    const [target] = await tx.select({ id: participants.id, role: participants.role, answer: participants.answer, leftAt: participants.leftAt, userId: participants.userId, name: user.name })
      .from(participants)
      .innerJoin(user, eq(user.id, participants.userId))
      .where(and(eq(participants.id, participantId), eq(participants.eventId, eventId)));
    // Only a member: someone who hasn't answered yet has nothing to be removed from, and someone gone is already gone.
    if (!target || target.answer === 'invited' || target.leftAt) throw notFound();
    if (target.role === 'host') throw conflict("You're organising this event, so you can't be removed from it.");
    if (!(await depart(tx, eventId, target.id, 'removed', now))) {
      throw conflict(`${target.name} is still on a bill here that isn't settled, so can't be removed yet.`);
    }
    await recordActivity(tx, {
      kind: 'removed_from_event', eventId, actorUserId: actor.id,
      details: { actorName: actor.name, eventTitle: event.title, subjectUserId: target.userId, subjectName: target.name },
      to: [actor.id, target.userId],
    }, now);
  });
}

/**
 * The daily sweep: whoever answered Can't go is taken off an event once its day has come, so the member list shows
 * who is really there. "Its day" is the Malaysian day it starts on, so the 9 AM job removes them that morning. An event
 * whose date is still being voted on has no date yet, and the organiser is never removed. Someone still tied to
 * money stays, and is tried again the next day, so they go once it's settled. Safe to run twice: whoever is gone is skipped.
 */
export async function removeDeclinedAfterDate(db: Db, now = new Date()): Promise<{ removed: number }> {
  const endOfToday = new Date(startOfMalaysiaDay(now).getTime() + DAY_MS);
  const due = await db.select({ id: participants.id, eventId: participants.eventId }).from(participants)
    .innerJoin(events, eq(events.id, participants.eventId))
    .where(and(
      eq(participants.answer, 'declined'), eq(participants.role, 'guest'), isNull(participants.leftAt), isNotNull(participants.userId),
      lt(events.startsAt, endOfToday),
      sql`not exists (select 1 from ${eventDateOptions} o where o.event_id = ${events.id})`,
    ))
    .orderBy(events.startsAt, participants.id);

  let removed = 0;
  for (const row of due) {
    const gone = await db.transaction(async tx => {
      const [event] = await tx.select({ title: events.title, hostId: events.hostId, startsAt: events.startsAt }).from(events).where(eq(events.id, row.eventId)).for('no key update');
      // Everything is read again under the lock: the date may have moved, a vote opened, or the person changed their mind.
      if (!event || event.startsAt >= endOfToday || await hasDateVote(tx, row.eventId)) return false;
      const [person] = await tx.select({ id: participants.id, answer: participants.answer, leftAt: participants.leftAt, userId: participants.userId, name: user.name })
        .from(participants)
        .innerJoin(user, eq(user.id, participants.userId))
        .where(eq(participants.id, row.id))
        .for('no key update', { of: participants });
      if (!person || person.answer !== 'declined' || person.leftAt) return false;
      if (!(await depart(tx, row.eventId, person.id, 'auto', now))) return false;
      await recordActivity(tx, {
        kind: 'auto_removed', eventId: row.eventId, actorUserId: null,
        details: { eventTitle: event.title, subjectUserId: person.userId, subjectName: person.name },
        to: [person.userId, event.hostId],
      }, now);
      return true;
    });
    if (gone) removed += 1;
  }
  return { removed };
}

/** The events the actor has left or been removed from, whose pages are no longer theirs to open. */
export async function eventsLeftBy(db: Db, actor: SessionUser): Promise<Set<string>> {
  const rows = await db.select({ eventId: participants.eventId }).from(participants)
    .where(and(eq(participants.userId, actor.id), isNotNull(participants.leftAt)));
  return new Set(rows.map(row => row.eventId));
}
