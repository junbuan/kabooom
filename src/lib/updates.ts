import { and, count, desc, eq, gte } from 'drizzle-orm';
import { recordActivity } from './activity';
import type { Db } from './db/client';
import { eventUpdates, events } from './db/schema';
import { conflict, notFound, validation } from './errors';
import { CANCELLED, eventAudience, requireOrganiser } from './events';
import { newId } from './ids';
import type { Notice } from './notify';
import type { SessionUser } from './session';

/**
 * Updates ("Post an update", review): the organiser tells everyone in an event something new, in their own words. It is kept on
 * the event page, newest first, for anyone who comes later, and emailed to everyone in the event except the one who wrote it,
 * people who turned notice emails off, and people who muted the event. It also lands in everyone's Notifications.
 */

/** The longest an update may be, in characters. The database holds the same limit. */
export const UPDATE_MAX = 1000;
/** How many updates an event may get in a day: each one is an email to everyone in it, so it is a limit on the mail it can cause. */
export const UPDATES_PER_DAY = 5;
/** How many updates the event page lists. */
export const UPDATES_SHOWN = 10;
/** How much of an update a notification line quotes. */
export const UPDATE_QUOTED = 140;

const DAY_MS = 24 * 60 * 60 * 1000;

/** What was typed, with the line endings of every device made one, blank lines never more than one, and the ends trimmed. */
export function normaliseUpdate(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** The start of an update, for a line that only has room for a little: cut at a word, with an ellipsis, and on one line. */
export function quoteUpdate(body: string, max = UPDATE_QUOTED): string {
  const flat = body.replace(/\s+/g, ' ').trim();
  const letters = [...flat];
  if (letters.length <= max) return flat;
  const cut = letters.slice(0, max).join('');
  const atWord = cut.lastIndexOf(' ');
  return `${(atWord > max / 2 ? cut.slice(0, atWord) : cut).replace(/[\s,;:.!?-]+$/, '')}…`;
}

export interface EventUpdate { id: string; authorName: string; body: string; createdAt: Date }

/**
 * Posts an update to an event. Only its organiser may, and not once it is cancelled. Everyone in the event is told in
 * Notifications and by `outbox`; the organiser's own line is written already read. An event takes `UPDATES_PER_DAY` a day.
 */
export async function postUpdate(db: Db, actor: SessionUser, eventId: string, text: string, now = new Date(), outbox?: Notice[]): Promise<{ id: string }> {
  return db.transaction(async tx => {
    // The event's row first, "for no key update", like every rule that changes what an event is: two updates at once count one after the other.
    const [event] = await tx.select({ title: events.title, cancelledAt: events.cancelledAt }).from(events).where(eq(events.id, eventId)).for('no key update');
    if (!event) throw notFound();
    await requireOrganiser(tx, actor, eventId);
    if (event.cancelledAt) throw conflict(CANCELLED);
    const body = normaliseUpdate(text);
    if (body === '') throw validation({ body: 'Write what you want to tell everyone.' });
    if ([...body].length > UPDATE_MAX) throw validation({ body: `Keep it to ${UPDATE_MAX.toLocaleString('en-US')} characters or fewer.` });
    const [{ today }] = await tx.select({ today: count() }).from(eventUpdates)
      .where(and(eq(eventUpdates.eventId, eventId), gte(eventUpdates.createdAt, new Date(now.getTime() - DAY_MS))));
    if (today >= UPDATES_PER_DAY) {
      throw conflict(`You've posted ${UPDATES_PER_DAY} updates in the last day, and each one is emailed to everyone. Change the plan instead, or post again tomorrow.`);
    }
    const id = newId();
    await tx.insert(eventUpdates).values({ id, eventId, authorUserId: actor.id, authorName: actor.name, body, createdAt: now });
    const audience = await eventAudience(tx, eventId);
    await recordActivity(tx, {
      kind: 'update_posted', eventId, actorUserId: actor.id,
      details: { actorName: actor.name, eventTitle: event.title, note: quoteUpdate(body) }, to: [actor.id, ...audience],
    }, now);
    outbox?.push({ kind: 'update_posted', eventId, actorUserId: actor.id, actorName: actor.name, eventTitle: event.title, to: audience, body });
    return { id };
  });
}

/** An event's updates, newest first. Reading them is for members: the page checks that before it asks. */
export async function listUpdates(db: Db, eventId: string, limit = UPDATES_SHOWN): Promise<EventUpdate[]> {
  return db.select({ id: eventUpdates.id, authorName: eventUpdates.authorName, body: eventUpdates.body, createdAt: eventUpdates.createdAt })
    .from(eventUpdates).where(eq(eventUpdates.eventId, eventId))
    .orderBy(desc(eventUpdates.createdAt), desc(eventUpdates.id)).limit(limit);
}
