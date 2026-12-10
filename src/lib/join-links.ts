import { and, count, eq, isNull, sql } from 'drizzle-orm';
import { recordActivity } from './activity';
import type { Db } from './db/client';
import { events, participants, user } from './db/schema';
import type { EventWhen } from './datetime';
import { CANCELLED, goingCount, hasDateVote, requireOrganiser, type Answer, type AnswerState } from './events';
import { conflict, limitExceeded, notFound } from './errors';
import { newId } from './ids';
import { MAX_PEOPLE } from './invites';
import type { SessionUser } from './session';

/**
 * The shareable invite link (spec §6.7): anyone with it can join after signing in, with no approval step.
 * Only the organiser sees it and can reset it. Joining by link sends no email.
 */

/** What /join/<token> shows. */
export type JoinLinkPage =
  | { kind: 'invalid' }
  | { kind: 'full' }
  /** The organiser removed this person: the link doesn't let them back in. */
  | { kind: 'removed' }
  | { kind: 'member'; eventId: string }
  /** The organiser cancelled the event; the person isn't in it. */
  | { kind: 'cancelled'; title: string }
  | { kind: 'summary'; title: string; when: EventWhen; place: string; hostName: string; dateVoteOpen: boolean; going: number };

const FULL = 'This event is full.';

/** The actor's row in an event: attached to their account, or a free invitation sent to their address. */
async function rowFor(db: Db, eventId: string, actor: SessionUser) {
  const [mine] = await db.select().from(participants).where(and(eq(participants.eventId, eventId), eq(participants.userId, actor.id)));
  if (mine) return mine;
  const [sent] = await db.select().from(participants)
    .where(and(eq(participants.eventId, eventId), eq(participants.email, actor.email.toLowerCase()), isNull(participants.userId)));
  return sent;
}

/** Everyone in the event, joined or only invited: the 50-people limit counts them all. People who have left don't count. */
async function peopleIn(db: Db, eventId: string): Promise<number> {
  const [{ n }] = await db.select({ n: count() }).from(participants).where(and(eq(participants.eventId, eventId), isNull(participants.leftAt)));
  return n;
}

/**
 * Opening a link shows the basics and nothing else about the event. Someone already in goes straight to it; a
 * newcomer to a full event is told so. Signed out, it's always the summary: who they are isn't known yet.
 */
export async function openJoinLink(db: Db, token: string, actor: SessionUser | null): Promise<JoinLinkPage> {
  const [event] = await db.select().from(events).where(eq(events.joinToken, token));
  if (!event) return { kind: 'invalid' };
  if (actor) {
    const row = await rowFor(db, event.id, actor);
    if (row?.leftReason === 'removed') return { kind: 'removed' };
    if (row?.userId === actor.id && row.answer !== 'invited' && !row.leftAt) return { kind: 'member', eventId: event.id };
  }
  // Nobody new can join a cancelled event; people in it were sent on above.
  if (event.cancelledAt) return { kind: 'cancelled', title: event.title };
  if (actor) {
    const row = await rowFor(db, event.id, actor);
    // Someone coming back after leaving needs a place, like a newcomer.
    if ((!row || row.leftAt) && (await peopleIn(db, event.id)) >= MAX_PEOPLE) return { kind: 'full' };
  }
  const [host] = await db.select({ name: user.name }).from(user).where(eq(user.id, event.hostId));
  return {
    kind: 'summary',
    title: event.title,
    when: { startsAt: event.startsAt, endsAt: event.endsAt, allDay: event.allDay },
    place: event.location,
    hostName: host?.name ?? '',
    dateVoteOpen: await hasDateVote(db, event.id),
    going: await goingCount(db, event.id),
  };
}

/**
 * Joins through the link: an invitation already sent to the person is used, otherwise they're added as a guest.
 * The event's row is locked first, so two taps never make two rows and two newcomers can't both take the last place.
 * It is locked "for no key update", not "for update": that still keeps out everything else that locks the row to change
 * who is in the event, but not a row that only points at it. Someone answering holds their own row, then writes an
 * Activity line naming the event; with "for update" here, that line would wait for this while this waits for their row,
 * and Postgres would end one of the two with "deadlock detected".
 */
export async function joinByLink(db: Db, actor: SessionUser, token: string, answer: Answer, now = new Date()): Promise<{ eventId: string }> {
  return db.transaction(async tx => {
    const [event] = await tx.select({ id: events.id, title: events.title, hostId: events.hostId, cancelledAt: events.cancelledAt }).from(events)
      .where(eq(events.joinToken, token)).for('no key update');
    if (!event) throw notFound();
    if (event.cancelledAt) throw conflict(CANCELLED);
    // Answering through the link shows in the person's and the organiser's Activity (spec §6.6).
    const answered = (previous: AnswerState) => recordActivity(tx, {
      kind: 'answered', eventId: event.id, actorUserId: actor.id,
      details: { actorName: actor.name, eventTitle: event.title, answer, previous, via: 'link' },
      to: [actor.id, event.hostId],
    }, now);
    const row = await rowFor(tx, event.id, actor);
    if (row?.leftReason === 'removed') throw conflict("You can't join this event.");
    if (row?.leftAt) {
      // Someone who left, or was taken off after saying Can't go, can come back through the link like a newcomer.
      if ((await peopleIn(tx, event.id)) >= MAX_PEOPLE) throw limitExceeded(FULL);
      await tx.update(participants).set({ answer, answeredAt: now, leftAt: null, leftReason: null }).where(eq(participants.id, row.id));
      await answered('invited');
      return { eventId: event.id };
    }
    if (row) {
      // The organiser is always going (spec §6.2.1): a post through the link changes nothing for them.
      if (row.role !== 'host' && (row.userId !== actor.id || row.answer !== answer)) {
        await tx.update(participants).set({ userId: actor.id, answer, answeredAt: now }).where(eq(participants.id, row.id));
        if (row.answer !== answer) await answered(row.answer as AnswerState);
      }
      return { eventId: event.id };
    }
    if ((await peopleIn(tx, event.id)) >= MAX_PEOPLE) throw limitExceeded(FULL);
    await tx.insert(participants).values({
      id: newId(), eventId: event.id, email: actor.email.toLowerCase(), userId: actor.id, role: 'guest', answer,
      sendStatus: 'sent', invitedAt: now, answeredAt: now,
    });
    await answered('invited');
    return { eventId: event.id };
  });
}

/** Gives the event a new link; the old one stops working at once. Only the organiser may. */
export async function resetJoinLink(db: Db, actor: SessionUser, eventId: string): Promise<void> {
  await requireOrganiser(db, actor, eventId);
  await db.transaction(async tx => {
    const [event] = await tx.update(events).set({ joinToken: sql`default` }).where(eq(events.id, eventId)).returning({ title: events.title });
    await recordActivity(tx, { kind: 'link_reset', eventId, actorUserId: actor.id, details: { actorName: actor.name, eventTitle: event.title }, to: [actor.id] });
  });
}
