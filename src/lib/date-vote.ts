import { and, asc, eq } from 'drizzle-orm';
import { recordActivity } from './activity';
import type { Db } from './db/client';
import { eventDateOptions, eventDateVotes, events, participants } from './db/schema';
import { formatEventWhen, parseEventWhen, sameWhen, type EventWhen, type WhenFields } from './datetime';
import { conflict, limitExceeded, validation } from './errors';
import { CANCELLED, eventAudience, listMembers, mustBeActive, requireMember, requireOrganiser } from './events';
import { newId } from './ids';
import type { Notice } from './notify';
import type { SessionUser } from './session';

/**
 * Voting on an event's date (spec §6.3). The organiser offers up to 6 dates, members tick the ones they can
 * make, and the organiser picks one: the event takes its time and the vote ends.
 */

export const MAX_DATE_OPTIONS = 6;
const GONE = "That date isn't an option any more.";

export interface DateOptionView {
  id: string;
  when: EventWhen;
  names: string[];
  youCanMake: boolean;
  /** How many ticked it. */
  count: number;
  /** Most ticks (and at least one): a tie marks every date in it. */
  leading: boolean;
}
export interface DateVoteView {
  options: DateOptionView[];
  /** How many members have ticked at least one date, of how many members there are (review suggestion 8). */
  voted: number;
  members: number;
  /** Members going or maybe going who have ticked nothing yet, in the order they joined: who the organiser may nudge. Not the people who said Can't go. */
  notVoted: { name: string; isYou: boolean }[];
}

/** Offers a date, read like the event's own When fields. Counted while the event is locked. */
export async function addDateOption(db: Db, actor: SessionUser, eventId: string, fields: WhenFields, now = new Date()): Promise<{ id: string }> {
  await requireOrganiser(db, actor, eventId);
  const read = parseEventWhen(fields, now);
  if (!read.ok) throw validation(read.errors as Record<string, string>);
  return db.transaction(async tx => {
    const [event] = await tx.select({ title: events.title, cancelledAt: events.cancelledAt }).from(events).where(eq(events.id, eventId)).for('update');
    if (event.cancelledAt) throw conflict(CANCELLED);
    const existing = await tx.select().from(eventDateOptions).where(eq(eventDateOptions.eventId, eventId));
    if (existing.some(option => sameWhen(option, read.when))) throw validation({ startDate: 'That date is already an option.' });
    if (existing.length >= MAX_DATE_OPTIONS) throw limitExceeded('A vote can have 6 dates at most.');
    const id = newId();
    await tx.insert(eventDateOptions).values({ id, eventId, ...read.when });
    // Everyone in the event hears there's a date to tick (review #1).
    await recordActivity(tx, {
      kind: 'date_option_added', eventId, actorUserId: actor.id,
      details: { actorName: actor.name, eventTitle: event.title, when: formatEventWhen(read.when, now) },
      to: [actor.id, ...await eventAudience(tx, eventId)],
    }, now);
    return { id };
  });
}

/** Takes a date out of the vote, with its ticks. */
export async function removeDateOption(db: Db, actor: SessionUser, eventId: string, optionId: string, now = new Date()): Promise<void> {
  await requireOrganiser(db, actor, eventId);
  await mustBeActive(db, eventId);
  await db.transaction(async tx => {
    // Whoever had ticked this date is told it's gone: their tick goes with it (review #1, F5). Read before the delete takes the ticks.
    const ticked = await tx.select({ userId: participants.userId }).from(eventDateVotes)
      .innerJoin(participants, eq(participants.id, eventDateVotes.participantId))
      .where(eq(eventDateVotes.optionId, optionId));
    const [removed] = await tx.delete(eventDateOptions)
      .where(and(eq(eventDateOptions.id, optionId), eq(eventDateOptions.eventId, eventId))).returning();
    if (!removed) return;
    const [event] = await tx.select({ title: events.title }).from(events).where(eq(events.id, eventId));
    await recordActivity(tx, {
      kind: 'date_option_removed', eventId, actorUserId: actor.id,
      details: { actorName: actor.name, eventTitle: event.title, when: formatEventWhen(removed, now) },
      to: [actor.id, ...ticked.map(vote => vote.userId)],
    }, now);
  });
}

/** Ticks or unticks "I can make it". A date that was just picked or removed is reported as gone. */
export async function setCanMake(db: Db, actor: SessionUser, eventId: string, optionId: string, canMake: boolean): Promise<void> {
  const me = await requireMember(db, actor, eventId);
  await mustBeActive(db, eventId);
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

/**
 * Picks a date: the event takes its time, and every option and tick is cleared in the same transaction. Everyone in the event
 * hears of it in Activity, and it is added to `outbox` to be emailed.
 */
export async function pickDate(db: Db, actor: SessionUser, eventId: string, optionId: string, now = new Date(), outbox?: Notice[]): Promise<EventWhen> {
  await requireOrganiser(db, actor, eventId);
  return db.transaction(async tx => {
    const [event] = await tx.select({ title: events.title, cancelledAt: events.cancelledAt }).from(events).where(eq(events.id, eventId)).for('update');
    if (event.cancelledAt) throw conflict(CANCELLED);
    const [option] = await tx.select().from(eventDateOptions)
      .where(and(eq(eventDateOptions.id, optionId), eq(eventDateOptions.eventId, eventId)));
    if (!option) throw conflict(GONE);
    const when: EventWhen = { startsAt: option.startsAt, endsAt: option.endsAt, allDay: option.allDay };
    await tx.update(events).set({ ...when, updatedAt: now }).where(eq(events.id, eventId));
    await tx.delete(eventDateOptions).where(eq(eventDateOptions.eventId, eventId));
    // Everyone in the event is told the date: nobody was, and one member found out from the event page (review #1).
    const audience = await eventAudience(tx, eventId);
    const written = formatEventWhen(when, now);
    await recordActivity(tx, {
      kind: 'date_picked', eventId, actorUserId: actor.id,
      details: { actorName: actor.name, eventTitle: event.title, when: written },
      to: [actor.id, ...audience],
    }, now);
    outbox?.push({ kind: 'date_picked', eventId, actorUserId: actor.id, actorName: actor.name, eventTitle: event.title, to: audience, when: written });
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
  const memberIds = new Set(members.map(member => member.participantId));
  const votedIds = new Set(votes.map(vote => vote.participantId));
  const shown = options.map(option => {
    const ticked = new Set(votes.filter(vote => vote.optionId === option.id).map(vote => vote.participantId));
    const names = members.filter(member => ticked.has(member.participantId)).map(member => member.name);
    return {
      id: option.id,
      when: { startsAt: option.startsAt, endsAt: option.endsAt, allDay: option.allDay },
      names,
      youCanMake: ticked.has(me.participantId),
      count: names.length,
    };
  });
  const most = Math.max(...shown.map(option => option.count));
  return {
    options: shown.map(option => ({ ...option, leading: option.count > 0 && option.count === most })),
    voted: new Set(votes.map(vote => vote.participantId).filter(id => memberIds.has(id))).size,
    members: members.length,
    notVoted: members.filter(member => member.answer !== 'declined' && !votedIds.has(member.participantId))
      .map(member => ({ name: member.name, isYou: member.participantId === me.participantId })),
  };
}
