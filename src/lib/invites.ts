import { z } from 'zod';
import { and, asc, count, eq, gte, inArray, isNull, or } from 'drizzle-orm';
import { recordActivity } from './activity';
import type { Db } from './db/client';
import { billPeople, bills, emailLog, events, participants, user } from './db/schema';
import { conflict, limitExceeded, notFound, validation } from './errors';
import { newId, newInviteToken, hashToken } from './ids';
import { recordEmails } from './mail/log';
import type { Mailer } from './mail/mailer';
import { inviteEmail } from './mail/templates';
import type { EventWhen } from './datetime';
import { CANCELLED, canRetryInvite, goingCount, hasDateVote, minutesUntilResend, requireOrganiser } from './events';
import type { SessionUser } from './session';
import type { NoticeKind } from './notice';

/** Inviting friends by email and joining through the link (Phase 1 §7.2; spec §5). */

export const MAX_PEOPLE = 50;
export const MAX_ADDRESSES = 20;
export const INVITES_PER_DAY = 100;

/** Everyone in the event, joined or only invited: the 50-people limit counts them all. People who have left don't count. */
export async function peopleIn(db: Db, eventId: string): Promise<number> {
  const [{ n }] = await db.select({ n: count() }).from(participants).where(and(eq(participants.eventId, eventId), isNull(participants.leftAt)));
  return n;
}

export type InviteResult = 'invited' | 'already_invited' | 'already_member' | 'invalid' | 'limit';
/** `baseUrl` is the site's address without a trailing slash (siteUrl in env.ts). */
export interface InviteDeps { db: Db; mailer: Mailer; baseUrl: string }
export type OpenInviteResult =
  | { kind: 'invalid' }
  | { kind: 'used' }
  /** They left, and the event has filled up since. */
  | { kind: 'full' }
  | { kind: 'ok'; eventId: string }
  /** The organiser cancelled the event; the person isn't in it. */
  | { kind: 'cancelled'; title: string }
  | { kind: 'summary'; title: string; when: EventWhen; place: string; hostName: string; dateVoteOpen: boolean; going: number };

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

/** The kind of notice a round of invitations makes: green if anyone was invited (the words go on to say what was left); otherwise amber if an address was refused, blue if everyone was already in or invited. */
export function inviteSummaryKind(results: readonly InviteResult[]): NoticeKind {
  if (results.includes('invited')) return 'done';
  return results.some(result => result === 'invalid' || result === 'limit') ? 'warn' : 'info';
}

/** The kind of notice a round of nudges makes: green if any went out again; otherwise blue, because nothing is wrong, they were all sent too recently or nobody is waiting. */
export function nudgeSummaryKind({ sent }: { sent: number; waiting: number }): NoticeKind {
  return sent > 0 ? 'done' : 'info';
}

/** How a round of nudges went, in one line (review F6): how many invitations went out again, and how many had gone out too recently. */
export function summariseNudge({ sent, waiting }: { sent: number; waiting: number }): string {
  const invitations = (n: number) => `${n} ${n === 1 ? 'invitation' : 'invitations'}`;
  if (sent === 0 && waiting === 0) return 'Nobody is waiting to answer.';
  if (sent === 0) return `${waiting === 1 ? 'That invitation was' : `All ${waiting} invitations were`} sent less than 10 minutes ago. Try again a little later.`;
  const again = `Sent ${invitations(sent)} again.`;
  return waiting === 0 ? again : `${again} ${waiting === 1 ? '1 more was' : `${waiting} more were`} sent less than 10 minutes ago, so ${waiting === 1 ? 'it was' : 'they were'} left.`;
}

/** The event, for its organiser. Members who aren't the organiser get `forbidden`. */
async function organiserOf(db: Db, actor: SessionUser, eventId: string) {
  await requireOrganiser(db, actor, eventId);
  const [event] = await db.select().from(events).where(eq(events.id, eventId));
  if (!event) throw notFound();
  return event;
}

async function invitesSentToday(db: Db, actor: SessionUser, now: Date): Promise<number> {
  const [row] = await db.select({ n: count() }).from(emailLog)
    .where(and(eq(emailLog.kind, 'invite'), eq(emailLog.sentBy, actor.id), gte(emailLog.createdAt, new Date(now.getTime() - 24 * 60 * 60 * 1000))));
  return row.n;
}

/** What became of one invitation's email. */
interface Delivery { participantId: string; email: string; status: 'sent' | 'failed'; error: string | null }

/** Emails one invitation. A failed send is reported, never thrown. */
async function sendInvitation(
  deps: InviteDeps,
  actor: SessionUser,
  event: EventWhen & { title: string; location: string; dateVoteOpen: boolean },
  invite: { participantId: string; email: string; token: string },
): Promise<Delivery> {
  const content = inviteEmail({
    hostName: actor.name,
    title: event.title,
    when: { startsAt: event.startsAt, endsAt: event.endsAt, allDay: event.allDay },
    place: event.location,
    link: `${deps.baseUrl}/invite/${invite.token}`,
    dateVoteOpen: event.dateVoteOpen,
  });
  try {
    await deps.mailer.send({ to: invite.email, ...content });
    return { participantId: invite.participantId, email: invite.email, status: 'sent', error: null };
  } catch (e) {
    return { participantId: invite.participantId, email: invite.email, status: 'failed', error: e instanceof Error ? e.message : String(e) };
  }
}

/** Records how some invitation emails went, on the invitations and in the email log, in a few queries however many. */
async function recordDeliveries(db: Db, actor: SessionUser, deliveries: Delivery[]): Promise<void> {
  const now = new Date();
  for (const status of ['sent', 'failed'] as const) {
    const ids = deliveries.filter(delivery => delivery.status === status).map(delivery => delivery.participantId);
    if (ids.length > 0) await db.update(participants).set({ sendStatus: status, lastSentAt: now }).where(inArray(participants.id, ids));
  }
  await recordEmails(db, deliveries.map(delivery => ({
    kind: 'invite', toEmail: delivery.email, sentBy: actor.id, participantId: delivery.participantId, status: delivery.status, error: delivery.error,
  })));
}

/** Works through `items` a few at a time, so a long list doesn't open a connection per address. */
async function inBatches<T>(items: T[], size: number, work: (batch: T[]) => Promise<void>): Promise<void> {
  for (let i = 0; i < items.length; i += size) await work(items.slice(i, i + size));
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
  if (event.cancelledAt) throw conflict(CANCELLED);
  const addresses = splitAddresses(text);
  if (addresses.length === 0) throw validation({ addresses: 'Enter at least one email address.' });
  if (addresses.length > MAX_ADDRESSES) throw validation({ addresses: 'Invite up to 20 people at a time.' });

  // Counted and added under a lock on the event's row. Joining by link locks the same row, at a weaker level that still
  // conflicts with this one, so an invitation and a join can't both take the last place (spec §6.7). The emails go out
  // afterwards, outside the lock.
  const { outcomes, toSend } = await deps.db.transaction(async tx => {
    const [locked] = await tx.select({ cancelledAt: events.cancelledAt }).from(events).where(eq(events.id, eventId)).for('update');
    if (locked?.cancelledAt) throw conflict(CANCELLED);
    const valid = new Set(addresses.filter(email => email.length <= 254 && emailSchema.safeParse(email).success));
    // Who is in the event already, and which addresses have accounts: each read once for every address.
    const existing = await tx.select({ id: participants.id, email: participants.email, userId: participants.userId, leftAt: participants.leftAt }).from(participants)
      .where(eq(participants.eventId, eventId));
    // People who left (or were removed) have a row still, but aren't in the event: inviting them again brings the row back.
    const present = existing.filter(row => row.leftAt === null);
    const departed = existing.filter(row => row.leftAt !== null);
    const accounts = valid.size > 0 ? await tx.select({ id: user.id, email: user.email }).from(user).where(inArray(user.email, [...valid])) : [];
    const accountOf = new Map(accounts.map(account => [account.email, account.id]));
    const inEvent = new Set(present.map(row => row.userId));
    const invited = new Set(present.map(row => row.email));
    let people = present.length;
    let sentToday = await invitesSentToday(tx, actor, now);
    const outcomes: { email: string; result: InviteResult }[] = [];
    const toSend: { participantId: string; email: string; token: string }[] = [];
    const rows: (typeof participants.$inferInsert)[] = [];
    const comingBack: { id: string; hash: string }[] = [];
    // People invited who already have an account: the invitation shows in their Activity too (spec §6.6).
    const invitedAccounts: string[] = [];

    for (const email of addresses) {
      if (!valid.has(email)) {
        outcomes.push({ email, result: 'invalid' });
        continue;
      }
      const accountId = accountOf.get(email) ?? null;
      const back = departed.find(row => row.email === email || (accountId !== null && row.userId === accountId));
      if (back) {
        if (people >= MAX_PEOPLE || sentToday >= INVITES_PER_DAY) {
          outcomes.push({ email, result: 'limit' });
          continue;
        }
        const { token, hash } = newInviteToken();
        comingBack.push({ id: back.id, hash });
        departed.splice(departed.indexOf(back), 1);
        people += 1;
        sentToday += 1;
        toSend.push({ participantId: back.id, email, token });
        if (back.userId) invitedAccounts.push(back.userId);
        outcomes.push({ email, result: 'invited' });
        continue;
      }
      if (accountId && inEvent.has(accountId)) {
        outcomes.push({ email, result: 'already_member' });
        continue;
      }
      if (invited.has(email)) {
        outcomes.push({ email, result: 'already_invited' });
        continue;
      }
      if (people >= MAX_PEOPLE || sentToday >= INVITES_PER_DAY) {
        outcomes.push({ email, result: 'limit' });
        continue;
      }
      const { token, hash } = newInviteToken();
      const participantId = newId();
      rows.push({
        id: participantId, eventId, email, userId: accountId, role: 'guest', answer: 'invited',
        inviteTokenHash: hash, sendStatus: 'pending', invitedAt: now,
      });
      invited.add(email);
      people += 1;
      sentToday += 1;
      toSend.push({ participantId, email, token });
      if (accountId) invitedAccounts.push(accountId);
      outcomes.push({ email, result: 'invited' });
    }
    if (rows.length > 0) await tx.insert(participants).values(rows);
    for (const { id, hash } of comingBack) {
      await tx.update(participants)
        .set({ leftAt: null, leftReason: null, answer: 'invited', answeredAt: null, inviteTokenHash: hash, sendStatus: 'pending' })
        .where(eq(participants.id, id));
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
  await inBatches(toSend, 3, async batch => {
    await recordDeliveries(deps.db, actor, await Promise.all(batch.map(invite => sendInvitation(deps, actor, voting, invite))));
  });
  return outcomes;
}

const WAIT = (minutes: number) => `You sent this a moment ago. You can send it again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
const DAILY_LIMIT_REACHED = "You've sent 100 invitations today. Try again tomorrow.";

/**
 * Sends an invitation nobody has answered again, with a new link (the old one stops working): a failed or stuck one at once, one
 * that went out ten minutes after it did. Counted toward the day's 100. The invitation is claimed under a lock on its row, so a
 * double tap sends it once.
 */
export async function retryInvite(deps: InviteDeps, actor: SessionUser, eventId: string, participantId: string, now = new Date()): Promise<void> {
  const event = await organiserOf(deps.db, actor, eventId);
  if (event.cancelledAt) throw conflict(CANCELLED);
  const invite = await deps.db.transaction(async tx => {
    const [row] = await tx.select().from(participants)
      .where(and(eq(participants.id, participantId), eq(participants.eventId, eventId), eq(participants.role, 'guest'))).for('update');
    // Only an invitation nobody has answered yet can be sent again; once answered, it isn't in the list any more.
    if (!row || row.answer !== 'invited' || row.leftAt) throw notFound();
    if (!canRetryInvite(row, now)) throw conflict(WAIT(minutesUntilResend(row, now)));
    if ((await invitesSentToday(tx, actor, now)) >= INVITES_PER_DAY) throw limitExceeded(DAILY_LIMIT_REACHED);
    const { token, hash } = newInviteToken();
    await tx.update(participants).set({ inviteTokenHash: hash, sendStatus: 'pending', lastSentAt: now }).where(eq(participants.id, row.id));
    return { participantId: row.id, email: row.email, token };
  });
  const delivery = await sendInvitation(deps, actor, { ...event, dateVoteOpen: await hasDateVote(deps.db, eventId) }, invite);
  await recordDeliveries(deps.db, actor, [delivery]);
}

/**
 * Sends every invitation nobody has answered that may be sent again (see retryInvite), within the day's 100. Says how many went
 * out and how many were left because they went out too recently.
 */
export async function nudgeUnanswered(deps: InviteDeps, actor: SessionUser, eventId: string, now = new Date()): Promise<{ sent: number; waiting: number }> {
  const event = await organiserOf(deps.db, actor, eventId);
  if (event.cancelledAt) throw conflict(CANCELLED);
  const { invites, waiting } = await deps.db.transaction(async tx => {
    const rows = await tx.select().from(participants)
      .where(and(eq(participants.eventId, eventId), eq(participants.role, 'guest'), eq(participants.answer, 'invited'), isNull(participants.leftAt)))
      .orderBy(asc(participants.invitedAt), asc(participants.id)).for('update');
    const due = rows.filter(row => canRetryInvite(row, now));
    const left = INVITES_PER_DAY - await invitesSentToday(tx, actor, now);
    if (due.length > 0 && left <= 0) throw limitExceeded(DAILY_LIMIT_REACHED);
    const invites: { participantId: string; email: string; token: string }[] = [];
    for (const row of due.slice(0, left)) {
      const { token, hash } = newInviteToken();
      await tx.update(participants).set({ inviteTokenHash: hash, sendStatus: 'pending', lastSentAt: now }).where(eq(participants.id, row.id));
      invites.push({ participantId: row.id, email: row.email, token });
    }
    return { invites, waiting: rows.length - due.length };
  });
  if (invites.length === 0) return { sent: 0, waiting };
  const voting = { ...event, dateVoteOpen: await hasDateVote(deps.db, eventId) };
  await inBatches(invites, 3, async batch => {
    await recordDeliveries(deps.db, actor, await Promise.all(batch.map(invite => sendInvitation(deps, actor, voting, invite))));
  });
  return { sent: invites.length, waiting };
}

/**
 * Withdraws an invitation nobody has answered (review F6): it leaves the list, and its link stops working. Someone who has been
 * on a bill here before (they left, and were invited again) keeps their row, marked as having left, so the bill keeps their name.
 * The organiser may, for an invitation only: a member is removed from the member list.
 */
export async function removeInvite(db: Db, actor: SessionUser, eventId: string, participantId: string, now = new Date()): Promise<void> {
  await requireOrganiser(db, actor, eventId);
  await db.transaction(async tx => {
    const [row] = await tx.select({ id: participants.id }).from(participants)
      .where(and(eq(participants.id, participantId), eq(participants.eventId, eventId), eq(participants.role, 'guest'), eq(participants.answer, 'invited'), isNull(participants.leftAt)))
      .for('update');
    if (!row) throw notFound();
    const [onABill] = await tx.select({ id: billPeople.id }).from(billPeople).where(eq(billPeople.participantId, participantId)).limit(1);
    const [paid] = await tx.select({ id: bills.id }).from(bills)
      .where(or(eq(bills.payerParticipantId, participantId), eq(bills.createdByParticipantId, participantId))).limit(1);
    if (onABill || paid) {
      await tx.update(participants).set({ leftAt: now, leftReason: 'left', inviteTokenHash: null }).where(eq(participants.id, participantId));
    } else {
      await tx.delete(participants).where(eq(participants.id, participantId));
    }
  });
}

/**
 * Brings someone who left back to an invitation they haven't answered yet, unless the event has filled up since. The event's row is
 * locked while the people are counted, as when joining by link (see `joinByLink`), so two can't both take the last place.
 */
async function comeBack(db: Db, eventId: string, participantId: string): Promise<'ok' | 'full' | 'invalid'> {
  return db.transaction(async tx => {
    await tx.select({ id: events.id }).from(events).where(eq(events.id, eventId)).for('no key update');
    // Looked at again now that nobody else can change it: the same link opened twice may have brought them back already.
    const [row] = await tx.select({ leftReason: participants.leftReason }).from(participants).where(eq(participants.id, participantId));
    if (!row || row.leftReason === 'removed') return 'invalid';
    if (row.leftReason === null) return 'ok';
    if ((await peopleIn(tx, eventId)) >= MAX_PEOPLE) return 'full';
    await tx.update(participants).set({ leftAt: null, leftReason: null, answer: 'invited', answeredAt: null }).where(eq(participants.id, participantId));
    return 'ok';
  });
}

/**
 * What an invitation link leads to (Phase 1 §7.2). Signed out, it shows a summary. Signed in, it attaches
 * the invitation to the actor if it is still free. Opening it doesn't answer it: an answer someone already
 * gave stays, and otherwise they pick Going, Maybe or Can't go on the event page (spec §6.2.2).
 */
export async function openInvite(db: Db, token: string, actor: SessionUser | null): Promise<OpenInviteResult> {
  const [row] = await db.select().from(participants).where(eq(participants.inviteTokenHash, hashToken(token)));
  // Someone the organiser removed isn't let back in by an old link, nor shown what the event is about, signed in or not.
  if (!row || row.leftReason === 'removed') return { kind: 'invalid' };
  const [event] = await db.select().from(events).where(eq(events.id, row.eventId));
  if (!event) return { kind: 'invalid' };
  // A cancelled event has nothing to answer; only someone already in it can still open it, to see it and its bills.
  if (event.cancelledAt) {
    const [inIt] = actor ? await db.select().from(participants).where(and(eq(participants.eventId, event.id), eq(participants.userId, actor.id))) : [];
    if (!inIt || inIt.answer === 'invited' || inIt.leftAt) return { kind: 'cancelled', title: event.title };
  }

  if (!actor) {
    const [host] = await db.select({ name: user.name }).from(user).where(eq(user.id, event.hostId));
    const when = { startsAt: event.startsAt, endsAt: event.endsAt, allDay: event.allDay };
    return { kind: 'summary', title: event.title, when, place: event.location, hostName: host?.name ?? '', dateVoteOpen: await hasDateVote(db, event.id), going: await goingCount(db, event.id) };
  }

  const ok = { kind: 'ok', eventId: event.id } as const;
  const [mine] = await db.select().from(participants).where(and(eq(participants.eventId, event.id), eq(participants.userId, actor.id)));
  if (mine) {
    // Removed under another address than this link was sent to: the same person all the same.
    if (mine.leftReason === 'removed') return { kind: 'invalid' };
    if (mine.leftAt) {
      const back = await comeBack(db, event.id, mine.id);
      if (back !== 'ok') return { kind: back };
    }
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
