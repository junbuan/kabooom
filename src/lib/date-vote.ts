import { and, asc, eq } from 'drizzle-orm';
import { recordActivity } from './activity';
import type { Db } from './db/client';
import { eventDateOptions, eventDateVotes, events } from './db/schema';
import { formatEventWhen, parseEventWhen, type EventWhen, type WhenFields } from './datetime';
import { conflict, forbidden, limitExceeded, validation } from './errors';
import { listMembers, requireMember, type MemberContext } from './events';
import { newId } from './ids';
import type { SessionUser } from './session';

/**
 * Voting on an event's date (spec §6.3). The organiser offers up to 6 dates, members tick the ones they can
 * make, and the organiser picks one: the event takes its time and the vote ends.
 */

export const MAX_DATE_OPTIONS = 6;
const GONE = "That date isn't an option any more.";

export interface DateOptionView { id: string; when: EventWhen; names: string[]; youCanMake: boolean }
export interface DateVoteView { options: DateOptionView[] }

async function organiser(db: Db, actor: SessionUser, eventId: string): Promise<MemberContext> {
  const me = await requireMember(db, actor, eventId);
  if (!me.isOrganiser) throw forbidden();
  return me;
}

const sameWhen = (a: EventWhen, b: EventWhen) =>
  a.startsAt.getTime() === b.startsAt.getTime() && (a.endsAt?.getTime() ?? null) === (b.endsAt?.getTime() ?? null) && a.allDay === b.allDay;

/** Offers a date, read like the event's own When fields. Counted while the event is locked. */
export async function addDateOption(db: Db, actor: SessionUser, eventId: string, fields: WhenFields, now = new Date()): Promise<{ id: string }> {
  await organiser(db, actor, eventId);
  const read = parseEventWhen(fields, now);
  if (!read.ok) throw validation(read.errors as Record<string, string>);
  return db.transaction(async tx => {
    const [event] = await tx.select({ title: events.title }).from(events).where(eq(events.id, eventId)).for('update');
    const existing = await tx.select().from(eventDateOptions).where(eq(eventDateOptions.eventId, eventId));
    if (existing.some(option => sameWhen(option, read.when))) throw validation({ startDate: 'That date is already an option.' });
    if (existing.length >= MAX_DATE_OPTIONS) throw limitExceeded('A vote can have 6 dates at most.');
    const id = newId();
    await tx.insert(eventDateOptions).values({ id, eventId, ...read.when });
    await recordActivity(tx, {
      kind: 'date_option_added', eventId, actorUserId: actor.id,
      details: { actorName: actor.name, eventTitle: event.title, when: formatEventWhen(read.when, now) }, to: [actor.id],
    }, now);
    return { id };
  });
}

/** Takes a date out of the vote, with its ticks. */
export async function removeDateOption(db: Db, actor: SessionUser, eventId: string, optionId: string, now = new Date()): Promise<void> {
  await organiser(db, actor, eventId);
  await db.transaction(async tx => {
    const [removed] = await tx.delete(eventDateOptions)
      .where(and(eq(eventDateOptions.id, optionId), eq(eventDateOptions.eventId, eventId))).returning();
    if (!removed) return;
    const [event] = await tx.select({ title: events.title }).from(events).where(eq(events.id, eventId));
    await recordActivity(tx, {
      kind: 'date_option_removed', eventId, actorUserId: actor.id,
      details: { actorName: actor.name, eventTitle: event.title, when: formatEventWhen(removed, now) }, to: [actor.id],
    }, now);
  });
}

/** Ticks or unticks "I can make it". A date that was just picked or removed is reported as gone. */
export async function setCanMake(db: Db, actor: SessionUser, eventId: string, optionId: string, canMake: boolean): Promise<void> {
  const me = await requireMember(db, actor, eventId);
  const [option] = await db.select({ id: eventDateOptions.id }).from(eventDateOptions)
    .where(and(eq(eventDateOptions.id, optionId), eq(eventDateOptions.eventId, eventId)));
  if (!option) throw conflict(GONE);
  if (!canMake) {
    await db.delete(eventDateVotes).where(and(eq(eventDateVotes.optionId, optionId), eq(eventDateVotes.participantId, me.participantId)));
    return;
  }
  try {
    await db.insert(eventDateVotes).values({ optionId, participantId: me.participantId }).onConflictDoNothing();
  } catch (error) {
    // The option went between the check and the tick (23503: its row is gone).
    if ((error as { cause?: { code?: string } }).cause?.code === '23503') throw conflict(GONE);
    throw error;
  }
}

/** Picks a date: the event takes its time, and every option and tick is cleared in the same transaction. */
export async function pickDate(db: Db, actor: SessionUser, eventId: string, optionId: string, now = new Date()): Promise<EventWhen> {
  await organiser(db, actor, eventId);
  return db.transaction(async tx => {
    const [event] = await tx.select({ title: events.title }).from(events).where(eq(events.id, eventId)).for('update');
    const [option] = await tx.select().from(eventDateOptions)
      .where(and(eq(eventDateOptions.id, optionId), eq(eventDateOptions.eventId, eventId)));
    if (!option) throw conflict(GONE);
    const when: EventWhen = { startsAt: option.startsAt, endsAt: option.endsAt, allDay: option.allDay };
    await tx.update(events).set({ ...when, updatedAt: now }).where(eq(events.id, eventId));
    await tx.delete(eventDateOptions).where(eq(eventDateOptions.eventId, eventId));
    await recordActivity(tx, {
      kind: 'date_picked', eventId, actorUserId: actor.id,
      details: { actorName: actor.name, eventTitle: event.title, when: formatEventWhen(when, now) }, to: [actor.id],
    }, now);
    return when;
  });
}

/** The vote as a member sees it, soonest date first; null when there's no vote. */
export async function getDateVote(db: Db, actor: SessionUser, eventId: string): Promise<DateVoteView | null> {
  const me = await requireMember(db, actor, eventId);
  const [options, votes, members] = await Promise.all([
    db.select().from(eventDateOptions).where(eq(eventDateOptions.eventId, eventId))
      .orderBy(asc(eventDateOptions.startsAt), asc(eventDateOptions.createdAt)),
    db.select({ optionId: eventDateVotes.optionId, participantId: eventDateVotes.participantId }).from(eventDateVotes)
      .innerJoin(eventDateOptions, eq(eventDateOptions.id, eventDateVotes.optionId))
      .where(eq(eventDateOptions.eventId, eventId)),
    listMembers(db, eventId, 'answered'),
  ]);
  if (options.length === 0) return null;
  return {
    options: options.map(option => {
      const ticked = new Set(votes.filter(vote => vote.optionId === option.id).map(vote => vote.participantId));
      return {
        id: option.id,
        when: { startsAt: option.startsAt, endsAt: option.endsAt, allDay: option.allDay },
        names: members.filter(member => ticked.has(member.participantId)).map(member => member.name),
        youCanMake: ticked.has(me.participantId),
      };
    }),
  };
}
