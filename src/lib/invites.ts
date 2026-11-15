import { z } from 'zod';
import { and, count, eq, gte, isNull } from 'drizzle-orm';
import { recordActivity } from './activity';
import type { Db } from './db/client';
import { emailLog, events, participants, user } from './db/schema';
import { conflict, forbidden, limitExceeded, notFound, validation } from './errors';
import { newId, newInviteToken, hashToken } from './ids';
import { recordEmail } from './mail/log';
import type { Mailer } from './mail/mailer';
import { inviteEmail } from './mail/templates';
import type { EventWhen } from './datetime';
import { hasDateVote } from './events';
import type { SessionUser } from './session';

/** Inviting friends by email and joining through the link (Phase 1 §7.2; spec §5). */

export const MAX_PEOPLE = 50;
export const MAX_ADDRESSES = 20;
export const INVITES_PER_DAY = 100;
export const RETRY_AFTER_MS = 120_000;

export type InviteResult = 'invited' | 'already_invited' | 'already_member' | 'invalid' | 'limit';
export interface InviteDeps { db: Db; mailer: Mailer; baseUrl: string }
export type OpenInviteResult =
  | { kind: 'invalid' }
  | { kind: 'cancelled' }
  | { kind: 'used' }
  | { kind: 'ok'; eventId: string }
  | { kind: 'summary'; title: string; when: EventWhen; place: string; hostName: string; dateVoteOpen: boolean };

const emailSchema = z.email();

/** Addresses pasted as a list: split on commas, spaces and new lines; tidied and de-duplicated, in order. */
export function splitAddresses(text: string): string[] {
  const seen = new Set<string>();
  for (const part of text.split(/[\s,;]+/)) {
    const email = part.trim().toLowerCase();
    if (email) seen.add(email);
  }
  return [...seen];
}

const SUMMARY: readonly [InviteResult, (n: number) => string][] = [
  ['invited', n => `${n} invited`],
  ['already_invited', n => `${n} already invited`],
  ['already_member', n => `${n} already in this event`],
  ['invalid', n => (n === 1 ? '1 not a valid email' : `${n} not valid emails`)],
  ['limit', n => `${n} over the limit`],
];

/** How a round of invitations went, in one line: only the outcomes that happened, in a fixed order. */
export function summariseInvites(results: readonly InviteResult[]): string {
  return SUMMARY
    .map(([kind, say]) => ({ count: results.filter(r => r === kind).length, say }))
    .filter(part => part.count > 0)
    .map(part => part.say(part.count))
    .join(' · ');
}

/** The organiser's own row in an event, and the event. Members who aren't the organiser get `forbidden`. */
async function organiserOf(db: Db, actor: SessionUser, eventId: string) {
  const [row] = await db.select().from(participants).where(and(eq(participants.eventId, eventId), eq(participants.userId, actor.id)));
  if (!row) throw notFound();
  if (row.role !== 'host') throw forbidden();
  const [event] = await db.select().from(events).where(eq(events.id, eventId));
  if (!event) throw notFound();
  return event;
}

async function invitesSentToday(db: Db, actor: SessionUser, now: Date): Promise<number> {
  const [row] = await db.select({ n: count() }).from(emailLog)
    .where(and(eq(emailLog.kind, 'invite'), eq(emailLog.sentBy, actor.id), gte(emailLog.createdAt, new Date(now.getTime() - 24 * 60 * 60 * 1000))));
  return row.n;
}

/** Emails one invitation and records how it went, on the invitation and in the email log. */
async function sendInvitation(
  deps: InviteDeps,
  actor: SessionUser,
  event: EventWhen & { title: string; location: string; dateVoteOpen: boolean },
  invite: { participantId: string; email: string; token: string },
): Promise<void> {
  const content = inviteEmail({
    hostName: actor.name,
    title: event.title,
    when: { startsAt: event.startsAt, endsAt: event.endsAt, allDay: event.allDay },
    place: event.location,
    link: `${deps.baseUrl}/invite/${invite.token}`,
    dateVoteOpen: event.dateVoteOpen,
  });
  let status: 'sent' | 'failed' = 'sent';
  let error: string | null = null;
  try {
    await deps.mailer.send({ to: invite.email, ...content });
  } catch (e) {
    status = 'failed';
    error = e instanceof Error ? e.message : String(e);
  }
  await deps.db.update(participants).set({ sendStatus: status, lastSentAt: new Date() }).where(eq(participants.id, invite.participantId));
  await recordEmail(deps.db, { kind: 'invite', toEmail: invite.email, sentBy: actor.id, participantId: invite.participantId, status, error });
}

/** Sends `work` over `items` a few at a time, so a long list doesn't open a connection per address. */
async function inBatches<T>(items: T[], size: number, work: (item: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(work));
}

/**
 * Invites each address. Each gets an outcome; nothing is created for an address that is invalid, already
 * in the event, or over a limit. An address that already has an account is attached at once, so the
 * invitation shows on that person's home page even if they never open the email.
 */
export async function inviteByEmail(
  deps: InviteDeps,
  actor: SessionUser,
  eventId: string,
  text: string,
  now = new Date(),
): Promise<{ email: string; result: InviteResult }[]> {
  const event = await organiserOf(deps.db, actor, eventId);
  const addresses = splitAddresses(text);
  if (addresses.length === 0) throw validation({ addresses: 'Enter at least one email address.' });
  if (addresses.length > MAX_ADDRESSES) throw validation({ addresses: 'Invite up to 20 people at a time.' });

  // Counted and added under a lock on the event's row. Joining by link takes the same lock, so an invitation
  // and a join can't both take the last place (spec §6.7). The emails go out afterwards, outside the lock.
  const { outcomes, toSend } = await deps.db.transaction(async tx => {
    await tx.select({ id: events.id }).from(events).where(eq(events.id, eventId)).for('update');
    const existing = await tx.select().from(participants).where(eq(participants.eventId, eventId));
    let people = existing.length;
    let sentToday = await invitesSentToday(tx, actor, now);
    const outcomes: { email: string; result: InviteResult }[] = [];
    const toSend: { participantId: string; email: string; token: string }[] = [];
    // People invited who already have an account: the invitation shows in their Activity too (spec §6.6).
    const invitedAccounts: string[] = [];

    for (const email of addresses) {
      if (email.length > 254 || !emailSchema.safeParse(email).success) {
        outcomes.push({ email, result: 'invalid' });
        continue;
      }
      const [account] = await tx.select({ id: user.id }).from(user).where(eq(user.email, email));
      if (account && existing.some(row => row.userId === account.id)) {
        outcomes.push({ email, result: 'already_member' });
        continue;
      }
      if (existing.some(row => row.email === email)) {
        outcomes.push({ email, result: 'already_invited' });
        continue;
      }
      if (people >= MAX_PEOPLE || sentToday >= INVITES_PER_DAY) {
        outcomes.push({ email, result: 'limit' });
        continue;
      }
      const { token, hash } = newInviteToken();
      const participantId = newId();
      await tx.insert(participants).values({
        id: participantId, eventId, email, userId: account?.id ?? null, role: 'guest', answer: 'invited',
        inviteTokenHash: hash, sendStatus: 'pending', invitedAt: now,
      });
      existing.push({ email, userId: account?.id ?? null } as (typeof existing)[number]);
      people += 1;
      sentToday += 1;
      toSend.push({ participantId, email, token });
      if (account) invitedAccounts.push(account.id);
      outcomes.push({ email, result: 'invited' });
    }
    if (toSend.length > 0) {
      await recordActivity(tx, {
        kind: 'invited', eventId, actorUserId: actor.id,
        details: { actorName: actor.name, eventTitle: event.title, count: toSend.length },
        to: [actor.id, ...invitedAccounts],
      }, now);
    }
    return { outcomes, toSend };
  });

  if (toSend.length === 0) return outcomes;
  const voting = { ...event, dateVoteOpen: await hasDateVote(deps.db, eventId) };
  await inBatches(toSend, 3, invite => sendInvitation(deps, actor, voting, invite));
  return outcomes;
}

/** Sends a failed or stuck invitation again, with a new link (the old one stops working). */
export async function retryInvite(deps: InviteDeps, actor: SessionUser, eventId: string, participantId: string, now = new Date()): Promise<void> {
  const event = await organiserOf(deps.db, actor, eventId);
  const [row] = await deps.db.select().from(participants)
    .where(and(eq(participants.id, participantId), eq(participants.eventId, eventId), eq(participants.role, 'guest')));
  // Only an invitation nobody has answered yet can be sent again; once answered, it isn't in the list any more.
  if (!row || row.answer !== 'invited') throw notFound();
  const lastTry = (row.lastSentAt ?? row.invitedAt).getTime();
  const retryable = row.sendStatus === 'failed' || (row.sendStatus === 'pending' && now.getTime() - lastTry > RETRY_AFTER_MS);
  if (!retryable) throw conflict('That invitation was sent. Ask them to check their spam folder.');
  if ((await invitesSentToday(deps.db, actor, now)) >= INVITES_PER_DAY) {
    throw limitExceeded("You've sent 100 invitations today. Try again tomorrow.");
  }
  const { token, hash } = newInviteToken();
  await deps.db.update(participants).set({ inviteTokenHash: hash, sendStatus: 'pending' }).where(eq(participants.id, row.id));
  await sendInvitation(deps, actor, { ...event, dateVoteOpen: await hasDateVote(deps.db, eventId) }, { participantId: row.id, email: row.email, token });
}

/**
 * What an invitation link leads to (Phase 1 §7.2). Signed out, it shows a summary. Signed in, it attaches
 * the invitation to the actor if it is still free. Opening it doesn't answer it: an answer someone already
 * gave stays, and otherwise they pick Going, Maybe or Can't go on the event page (spec §6.2.2).
 */
export async function openInvite(db: Db, token: string, actor: SessionUser | null): Promise<OpenInviteResult> {
  const [row] = await db.select().from(participants).where(eq(participants.inviteTokenHash, hashToken(token)));
  if (!row) return { kind: 'invalid' };
  const [event] = await db.select().from(events).where(eq(events.id, row.eventId));
  if (!event) return { kind: 'invalid' };
  if (event.cancelledAt) return { kind: 'cancelled' };

  if (!actor) {
    const [host] = await db.select({ name: user.name }).from(user).where(eq(user.id, event.hostId));
    const when = { startsAt: event.startsAt, endsAt: event.endsAt, allDay: event.allDay };
    return { kind: 'summary', title: event.title, when, place: event.location, hostName: host?.name ?? '', dateVoteOpen: await hasDateVote(db, event.id) };
  }

  const ok = { kind: 'ok', eventId: event.id } as const;
  const [mine] = await db.select().from(participants).where(and(eq(participants.eventId, event.id), eq(participants.userId, actor.id)));
  if (mine) {
    // Already in through this row or another one; a spare, unattached invitation is tidied away.
    if (mine.id !== row.id && row.userId === null) await db.delete(participants).where(and(eq(participants.id, row.id), isNull(participants.userId)));
    return ok;
  }
  if (row.userId !== null) return { kind: 'used' };

  // Only one person can take a free invitation, even if two open the link at the same moment.
  const taken = await db.update(participants)
    .set({ userId: actor.id })
    .where(and(eq(participants.id, row.id), isNull(participants.userId)))
    .returning({ id: participants.id });
  if (taken.length > 0) return ok;
  const [after] = await db.select({ userId: participants.userId }).from(participants).where(eq(participants.id, row.id));
  return after?.userId === actor.id ? ok : { kind: 'used' };
}

/**
 * Runs after every sign-in: invitations sent to this person's address are attached to their account, and
 * a spare one in an event they're already in is tidied away. Every account's address is proven, so this is safe.
 */
export async function linkInvitesForUser(db: Db, userId: string): Promise<void> {
  const [account] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId));
  if (!account) return;
  const free = await db.select().from(participants).where(and(eq(participants.email, account.email.toLowerCase()), isNull(participants.userId)));
  for (const row of free) {
    const [already] = await db.select({ id: participants.id }).from(participants)
      .where(and(eq(participants.eventId, row.eventId), eq(participants.userId, userId)));
    if (already) await db.delete(participants).where(and(eq(participants.id, row.id), isNull(participants.userId)));
    else await db.update(participants).set({ userId }).where(and(eq(participants.id, row.id), isNull(participants.userId)));
  }
}
