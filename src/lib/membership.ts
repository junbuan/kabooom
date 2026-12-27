import { and, eq, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { recordActivity } from './activity';
import type { Db } from './db/client';
import { billPeople, billShares, bills, eventDateOptions, eventDateVotes, events, participants, user } from './db/schema';
import { startOfMalaysiaDay } from './datetime';
import { conflict, notFound } from './errors';
import { CANCELLED, eventAudience, hasDateVote, requireMember, requireOrganiser } from './events';
import type { Notice } from './notify';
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
const CANT_LEAVE_ORGANISER = "You're organising this event, so you can't leave it. Hand it over to someone else, or delete it.";
const CANT_LEAVE_MONEY = "You're still on a bill here that isn't settled. Once it's all paid up, you can leave.";

/*
 * Every lock here is "for no key update", never "for update". The stronger one also stops anything that merely points at
 * the row, such as an Activity line naming the event or an entry on a bill naming the person; and one of those, running
 * in a bill's or a person's own transaction while this waits for that bill or person, leaves the two waiting on each
 * other. "No key update" still keeps out everything that changes the rows. The order is always the event, then the
 * person where a rule reads them under a lock, then the event's bills.
 */

/**
 * Whether the participant a query is reading is tied to money in their event: they're the payer of an open bill or have an entry
 * on one, or they owe or are owed on a closed bill with a share not yet confirmed as paid. Someone marked "not on this bill" isn't.
 * Being Going with no entry on an open bill doesn't count: an open bill lists the people Going plus anyone with an entry
 * (spec §6.2.4), so saying Maybe would take them off it just the same, and nothing is owed on it until it closes.
 *
 * It is a part of a query, so that one question can cover every event a person is in. The table's name is written out beside each
 * column because Drizzle leaves it off a column selected from one table alone, and `event_id` by itself would then be the bill's own.
 */
export const tiedToMoney = sql<boolean>`(exists (
    select 1 from ${bills} b left join ${billPeople} bp on bp.bill_id = b.id and bp.participant_id = ${participants}.id
    where b.event_id = ${participants}.event_id and b.status = 'open' and (b.payer_participant_id = ${participants}.id or bp.status <> 'not_on_bill')
  ) or exists (
    select 1 from ${billShares} s join ${bills} b on b.id = s.bill_id join ${billPeople} bp on bp.id = s.bill_person_id
    where b.event_id = ${participants}.event_id and s.payment_status <> 'paid' and (b.payer_participant_id = ${participants}.id or bp.participant_id = ${participants}.id)
  ))`;

/** Whether money ties one person to the event they are in (see tiedToMoney). */
async function holdsMoney(tx: Db, participantId: string): Promise<boolean> {
  const [tied] = await tx.select({ id: participants.id }).from(participants).where(and(eq(participants.id, participantId), tiedToMoney));
  return tied !== undefined;
}

/**
 * Takes a member out, unless money ties them to the event: false then, and nothing changes. The event's bills are held
 * first, so none can close (and create a new share for them) while this runs. Their ticks on a date vote go too.
 */
async function depart(tx: Db, eventId: string, participantId: string, reason: LeftReason, now: Date): Promise<boolean> {
  await tx.select({ id: bills.id }).from(bills).where(eq(bills.eventId, eventId)).for('no key update');
  if (await holdsMoney(tx, participantId)) return false;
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
 * Hands an event to another member (review #19): they become its organiser, and whoever hands it over stays in it as a member
 * who is Going, free to leave once nothing ties them to money. Only the organiser may, and only to someone who has said Going.
 * Everyone in the event sees it in Activity; the new organiser is also told by `outbox`. A cancelled event can't be handed over.
 */
export async function handOverOrganiser(
  db: Db, actor: SessionUser, eventId: string, participantId: string, now = new Date(), outbox?: Notice[],
): Promise<void> {
  await db.transaction(async tx => {
    // The event's row first, "for no key update", like every rule that changes who is in it or what an event is.
    const [event] = await tx.select({ title: events.title, cancelledAt: events.cancelledAt }).from(events).where(eq(events.id, eventId)).for('no key update');
    if (!event) throw notFound();
    const me = await requireOrganiser(tx, actor, eventId);
    if (event.cancelledAt) throw conflict(CANCELLED);
    const [target] = await tx.select({ id: participants.id, userId: participants.userId, answer: participants.answer, leftAt: participants.leftAt, name: user.name })
      .from(participants)
      .innerJoin(user, eq(user.id, participants.userId))
      .where(and(eq(participants.id, participantId), eq(participants.eventId, eventId)));
    // Only a member: someone who hasn't answered has no place in the event yet, and someone gone is gone.
    if (!target || target.userId === null || target.answer === 'invited' || target.leftAt) throw notFound();
    if (target.id === me.participantId) throw conflict("You're already organising this event.");
    if (target.answer !== 'going') throw conflict(`${target.name} hasn't said they're going. Hand it to someone who is.`);
    // Who the event belongs to, and the two roles, change together.
    await tx.update(events).set({ hostId: target.userId, updatedAt: now }).where(eq(events.id, eventId));
    await tx.update(participants).set({ role: 'guest' }).where(eq(participants.id, me.participantId));
    await tx.update(participants).set({ role: 'host' }).where(eq(participants.id, target.id));
    await recordActivity(tx, {
      kind: 'organiser_changed', eventId, actorUserId: actor.id,
      details: { actorName: actor.name, eventTitle: event.title, subjectUserId: target.userId, subjectName: target.name },
      to: [actor.id, ...(await eventAudience(tx, eventId))],
    }, now);
    outbox?.push({ kind: 'organiser_changed', eventId, actorUserId: actor.id, actorName: actor.name, eventTitle: event.title, to: [target.userId] });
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
