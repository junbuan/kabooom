import { z } from 'zod';
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { recordActivity } from './activity';
import type { Db } from './db/client';
import { billPeople, bills, billShares, eventDateOptions, events, participants, user } from './db/schema';
import { formatEventWhen, formatYmd, isPastEvent, isYmd, parseEventWhen, sameWhen, startOfMalaysiaDay, whenFields, type EventWhen, type WhenFields } from './datetime';
import { conflict, forbidden, notFound, validation } from './errors';
import { newId } from './ids';
import type { Notice } from './notify';
import type { SessionUser } from './session';

/**
 * Events: creating, seeing, listing and answering (spec §5, §6.2; Phase 1 §7.1).
 * A member is someone who has answered Going, Maybe or Can't go: their participant row has an account and an
 * `answer` other than 'invited'. The organiser is a member from the start, and always going. Someone who has left, been
 * removed, or been taken off after saying Can't go (`leftAt` set, see membership.ts) is no longer a member, though their
 * row stays so the bills they were on keep their names.
 */

/** What a rule says when the organiser has cancelled the event it was asked to change (review F8). */
export const CANCELLED = 'This event was cancelled.';

/** An invitation still sending after this long is taken to be stuck, and can be sent again. */
export const RETRY_AFTER_MS = 2 * 60 * 1000;
/** An invitation that went out can be sent again once it is this old (Phase 1 §7.2: a 10-minute cooldown). */
export const RESEND_AFTER_MS = 10 * 60 * 1000;
/** How many past events History shows at first, and how many more each "Show older" adds. */
export const PAST_SHOWN = 30;
/** The most past events History will show, however far "Show older" has been pressed. */
export const PAST_MAX = 300;

/** An optional field of the event form. Astro sends one left empty as undefined, which reads as ''. */
const optionalText = z.string().max(20).optional();

/** The event form's fields, each checked on its own. `checkEvent` checks them together. */
export const eventFields = z.object({
  title: z.string().trim().min(1, 'Give the event a name.').max(80, 'Keep it to 80 characters or fewer.'),
  startDate: optionalText,
  startTime: optionalText,
  endDate: optionalText,
  endTime: optionalText,
  place: z.string().trim().min(1, 'Say where it is.').max(120, 'Keep it to 120 characters or fewer.'),
  // Generous here: the limit is checked on the plan as stored, where each line break counts once.
  plan: z.string().max(10_000).optional(),
  /** The day by which the organiser would like answers (`YYYY-MM-DD`); empty for none. Checked against the start date by `checkEvent`. */
  answerBy: optionalText,
});

/** The New event form's fields: the event's own, and the token that tells a form sent twice from two forms. */
export const newEventFields = eventFields.extend({
  submitToken: z.string().max(64).optional(),
  /** Plan again: the event this one was copied from, and whether to invite the people who were in it (see plan-again.ts). */
  fromEventId: z.string().max(64).optional(),
  inviteSame: z.enum(['yes']).optional(),
});

export const PLAN_MAX = 4000;
const PLAN_TOO_LONG = 'Keep the plan to 4,000 characters or fewer.';

/** A plan as stored (spec §6.5): browsers send line breaks as CRLF; each becomes one \n, and the ends are trimmed. */
export function normalisePlan(plan: string): string {
  return plan.replace(/\r\n?/g, '\n').trim();
}

type WhenInput = Partial<Record<keyof WhenFields, string | undefined>> & { plan?: string; answerBy?: string };
const whenOf = (input: WhenInput): WhenFields =>
  ({ startDate: input.startDate ?? '', startTime: input.startTime ?? '', endDate: input.endDate ?? '', endTime: input.endTime ?? '' });

/**
 * The event form's checks across fields (spec §6.4), one message beside each field that needs it. `now` is
 * read when the check runs, so a long-open form still checks against today.
 */
export function checkEvent(now?: Date) {
  return <T extends WhenInput>(input: T, ctx: z.RefinementCtx<T>) => {
    const read = parseEventWhen(whenOf(input), now ?? new Date());
    if (!read.ok) for (const [field, message] of Object.entries(read.errors)) ctx.addIssue({ code: 'custom', path: [field], message });
    if (normalisePlan(input.plan ?? '').length > PLAN_MAX) ctx.addIssue({ code: 'custom', path: ['plan'], message: PLAN_TOO_LONG });
    const answerBy = (input.answerBy ?? '').trim();
    if (answerBy !== '') {
      if (!isYmd(answerBy)) ctx.addIssue({ code: 'custom', path: ['answerBy'], message: 'Pick a date.' });
      // The day is for answering before the event: on its start date at the latest. An old date is harmless, so it is not refused (an old event can still be edited).
      else if (read.ok && answerBy > whenFields(read.when).startDate) ctx.addIssue({ code: 'custom', path: ['answerBy'], message: "Pick a day on or before the event's start date." });
    }
  };
}

/** The new-event form. */
export function eventInputSchemaAt(now?: Date) {
  return newEventFields.superRefine(checkEvent(now));
}

export const eventInputSchema = eventInputSchemaAt();

/** What the event form sends. A When field left out reads as empty. */
export interface EventInput {
  title: string;
  place: string;
  startDate?: string;
  startTime?: string;
  endDate?: string;
  endTime?: string;
  /** The plan or itinerary; absent reads as none. */
  plan?: string;
  /** The day by which answers are wanted, `YYYY-MM-DD`; absent or empty reads as no deadline. */
  answerBy?: string;
  /** The New event form's token (review U1): sending the same form twice makes one event. Not part of editing. */
  submitToken?: string;
  /** Editing only (review #14): whether members see the invite link too. Absent leaves it as it is. */
  membersCanInvite?: boolean;
}
export interface EventTile extends EventWhen {
  id: string;
  title: string;
  place: string;
  /** How many are Going. */
  memberCount: number;
  isOrganiser: boolean;
  /** The actor's answer; `invited` on an invitation not yet answered. */
  answer: AnswerState;
  /** True while the event's date is being voted on (spec §6.3): its time reads "Date to be decided". */
  dateVoteOpen: boolean;
  /** True once the organiser has cancelled it. */
  cancelled: boolean;
}
export interface EventLists { invitations: EventTile[]; upcoming: EventTile[]; past: EventTile[]; olderPastHidden: boolean }
/** An answer someone gave (spec §6.2); `invited` means they haven't answered yet. */
export type Answer = 'going' | 'maybe' | 'declined';
export type AnswerState = Answer | 'invited';

/** `left` is true for someone who has since left the event: only bills, which keep their history, still list them. */
export interface EventMember { participantId: string; userId: string; name: string; isOrganiser: boolean; answer: Answer; left: boolean }
/** Who `listMembers` lists: those Going, everyone who answered, or (for a bill's history) everyone who ever answered. */
export type MemberFilter = 'going' | 'answered' | 'ever';
export interface PendingInvite { participantId: string; email: string; sendStatus: 'pending' | 'sent' | 'failed'; canRetry: boolean }
export interface EventView extends EventWhen {
  id: string;
  title: string;
  place: string;
  organiserName: string;
  /** The plan or itinerary; '' unless you have joined (spec §6.5). */
  plan: string;
  /** `joined` means the actor has answered, whatever they answered: they're a member (spec §6.2.1). */
  you: { participantId: string; isOrganiser: boolean; joined: boolean; answer: AnswerState; /** You turned this event's emails and new-notification dots off. */ muted: boolean };
  /** Empty unless you have answered. Going first (the organiser first), then Maybe, then Can't go. */
  members: EventMember[];
  /** Invited people who haven't joined yet; 0 unless you have joined. */
  waitingCount: number;
  /** For the organiser: everyone invited who hasn't joined yet. Empty for anyone else. */
  invites: PendingInvite[];
  /** The invite link's secret (spec §6.7): the organiser's, and every member's when the organiser lets members share it. Null for anyone else. */
  joinToken: string | null;
  /** Whether the organiser lets members share the invite link (review #14). */
  membersCanInvite: boolean;
  /** True while the event's date is being voted on (spec §6.3). Everyone invited sees it, answered or not. */
  dateVoteOpen: boolean;
  /** True once the organiser has cancelled it: it takes no more answers, invitations or edits (review F8). */
  cancelled: boolean;
  /** True once its last day is over and its date isn't being voted on (review F7). It still takes answers: bills are split afterwards. */
  ended: boolean;
  /** Where the photos are, once the organiser has said; shown to members only. */
  albumUrl: string | null;
  /** The day by which the organiser would like answers (`YYYY-MM-DD`), or null. Everyone invited sees it. */
  answerBy: string | null;
}
export interface MemberContext { eventId: string; participantId: string; isOrganiser: boolean }

/**
 * Who is coming, in a line: "6 going · 2 maybe · 5 waiting". Going always shows; the rest only when someone is in them. `waiting` is
 * the people invited who haven't answered. Nobody's name is in it, so it can sit where the whole event can see it.
 */
export function headcountLine(counts: { going: number; maybe: number; declined: number; waiting: number }): string {
  return [
    `${counts.going} going`,
    counts.maybe > 0 && `${counts.maybe} maybe`,
    counts.declined > 0 && `${counts.declined} can't go`,
    counts.waiting > 0 && `${counts.waiting} waiting`,
  ].filter(Boolean).join(' · ');
}

/** Turns a failed zod check into a rule error with one message per field. */
function invalid(error: z.ZodError): never {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? 'form');
    fields[field] ??= issue.message;
  }
  throw validation(fields);
}

/** Checks the event form's input the way the action does, and reads its When fields. */
function readEventInput(input: EventInput, now: Date): { title: string; place: string; when: EventWhen; plan: string; answerBy: string | null } {
  const parsed = eventInputSchemaAt(now).safeParse(input);
  if (!parsed.success) invalid(parsed.error);
  const read = parseEventWhen(whenOf(parsed.data), now);
  // The schema has already run this check, so it can't fail here.
  if (!read.ok) throw validation(read.errors);
  return { title: parsed.data.title, place: parsed.data.place, when: read.when, plan: normalisePlan(parsed.data.plan ?? ''), answerBy: (parsed.data.answerBy ?? '').trim() || null };
}

/**
 * Creates an event; the actor becomes its organiser and first member. The form's token says which form this is: sent a
 * second time (review U1: a double tap made two events), whether one after the other or at once, it gives back the
 * event the first send made and writes nothing. A person's creations go through one at a time, so the second always
 * sees the first. Without a token every send makes an event.
 */
export async function createEvent(db: Db, actor: SessionUser, input: EventInput, now = new Date()): Promise<{ id: string }> {
  const { title, place, when, plan, answerBy } = readEventInput(input, now);
  const submitToken = input.submitToken?.trim() || null;
  const id = await db.transaction(async tx => {
    if (submitToken) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`create-event:${actor.id}`}))`);
      const [again] = await tx.select({ id: events.id }).from(events).where(and(eq(events.hostId, actor.id), eq(events.submitToken, submitToken)));
      if (again) return again.id;
    }
    const created = newId();
    await tx.insert(events).values({ id: created, hostId: actor.id, title, location: place, description: plan, answerBy, submitToken, ...when });
    await tx.insert(participants).values({
      id: newId(), eventId: created, email: actor.email.toLowerCase(), userId: actor.id, role: 'host', answer: 'going',
      sendStatus: 'sent', invitedAt: now, answeredAt: now,
    });
    await recordActivity(tx, { kind: 'event_created', eventId: created, actorUserId: actor.id, details: { actorName: actor.name, eventTitle: title }, to: [actor.id] }, now);
    return created;
  });
  return { id };
}

/** What an edit changed, for the organiser's Activity (spec §6.6). The plan says only that it changed. */
function eventChanges(
  before: { title: string; location: string; description: string; answerBy: string | null } & EventWhen,
  after: { title: string; place: string; plan: string; when: EventWhen; answerBy: string | null },
  now: Date,
): { field: string; from?: string; to?: string }[] {
  const changes: { field: string; from?: string; to?: string }[] = [];
  if (before.title !== after.title) changes.push({ field: 'title', from: before.title, to: after.title });
  if (!sameWhen(before, after.when)) changes.push({ field: 'when', from: formatEventWhen(before, now), to: formatEventWhen(after.when, now) });
  if (before.location !== after.place) changes.push({ field: 'place', from: before.location, to: after.place });
  if (before.description !== after.plan) changes.push({ field: 'plan' });
  if (before.answerBy !== after.answerBy) {
    changes.push({ field: 'answerBy', from: before.answerBy ? formatYmd(before.answerBy, now) : 'none', to: after.answerBy ? formatYmd(after.answerBy, now) : 'none' });
  }
  return changes;
}

/**
 * Changes an event's title, time, place and plan (spec §6.6). Only the organiser may. Everyone in the event sees it in their
 * Activity, and a change to its name, date or place is added to `outbox` to be emailed (a change to the plan alone is not).
 */
export async function updateEvent(db: Db, actor: SessionUser, eventId: string, input: EventInput, now = new Date(), outbox?: Notice[]): Promise<void> {
  await requireOrganiser(db, actor, eventId);
  const { title, place, when, plan, answerBy } = readEventInput(input, now);
  await db.transaction(async tx => {
    const [before] = await tx.select().from(events).where(eq(events.id, eventId)).for('update');
    if (!before) throw notFound();
    if (before.cancelledAt) throw conflict(CANCELLED);
    // Who may share the link is a setting, not a change to the event: nobody is told about it, and a form that doesn't send it keeps it.
    const sharing = input.membersCanInvite === undefined ? {} : { membersCanInvite: input.membersCanInvite };
    await tx.update(events).set({ title, location: place, description: plan, answerBy, ...when, ...sharing, updatedAt: now }).where(eq(events.id, eventId));
    const changes = eventChanges(before, { title, place, plan, when, answerBy }, now);
    if (changes.length > 0) {
      const audience = await eventAudience(tx, eventId);
      await recordActivity(tx, {
        kind: 'event_edited', eventId, actorUserId: actor.id, details: { actorName: actor.name, eventTitle: title, changes },
        to: [actor.id, ...audience],
      }, now);
      // Only a change to the name, date or place is emailed: the plan and the answer-by date are read on the page.
      if (changes.some(change => change.field !== 'plan' && change.field !== 'answerBy')) {
        outbox?.push({ kind: 'event_changed', eventId, actorUserId: actor.id, actorName: actor.name, eventTitle: title, to: audience, changes });
      }
    }
  });
}

/**
 * Members of an event in bill order: the organiser, then by invitation time. `going` (the default) is who
 * new bills list; `answered` is everyone who answered, who changed their mind included. Both leave out people who
 * have left the event. `ever` keeps them, flagged `left`, for bills: a closed bill keeps its people and its payer's name. So does
 * someone invited back who hasn't answered yet, when a bill has them on it.
 */
export async function listMembers(db: Db, eventId: string, include: MemberFilter = 'going'): Promise<EventMember[]> {
  return (await listMembersByEvent(db, [eventId], include)).get(eventId) ?? [];
}

/** Whether a bill of the event has the participant on it, or was paid by them. */
const onABill = sql`exists (
  select 1 from ${bills} b left join ${billPeople} bp on bp.bill_id = b.id and bp.participant_id = ${participants.id}
  where b.event_id = ${participants.eventId} and (b.payer_participant_id = ${participants.id} or bp.id is not null))`;

/** Members of several events in one query, each list in bill order (see listMembers). */
export async function listMembersByEvent(db: Db, eventIds: string[], include: MemberFilter = 'going'): Promise<Map<string, EventMember[]>> {
  const byEvent = new Map<string, EventMember[]>(eventIds.map(id => [id, []]));
  if (eventIds.length === 0) return byEvent;
  const rows = await db
    .select({
      eventId: participants.eventId, participantId: participants.id, userId: participants.userId, name: user.name, role: participants.role,
      answer: participants.answer, leftAt: participants.leftAt,
    })
    .from(participants)
    .innerJoin(user, eq(user.id, participants.userId))
    .where(and(
      inArray(participants.eventId, eventIds),
      include === 'going' ? eq(participants.answer, 'going') : include === 'ever' ? or(ne(participants.answer, 'invited'), onABill) : ne(participants.answer, 'invited'),
      include === 'ever' ? undefined : isNull(participants.leftAt),
    ))
    .orderBy(sql`${participants.role} = 'host' desc`, asc(participants.invitedAt), asc(participants.id));
  for (const r of rows) {
    byEvent.get(r.eventId)?.push({
      participantId: r.participantId, userId: r.userId!, name: r.name, isOrganiser: r.role === 'host', answer: r.answer as Answer,
      // Invited back isn't back: they are in the event again once they answer.
      left: r.leftAt !== null || r.answer === 'invited',
    });
  }
  return byEvent;
}

async function myRow(db: Db, actor: SessionUser, eventId: string) {
  const [row] = await db.select().from(participants).where(and(eq(participants.eventId, eventId), eq(participants.userId, actor.id)));
  return row;
}

/**
 * Lets in members: people who have answered the event, whatever they answered (spec §6.2.1). Everyone else
 * gets not_found. Someone who can't go still sees the event and settles what they owe.
 */
export async function requireMember(db: Db, actor: SessionUser, eventId: string): Promise<MemberContext> {
  return memberContext(eventId, await myRow(db, actor, eventId));
}

/** Lets in the organiser only. Other members get forbidden; everyone else not_found, as for requireMember. */
export async function requireOrganiser(db: Db, actor: SessionUser, eventId: string): Promise<MemberContext> {
  const me = await requireMember(db, actor, eventId);
  if (!me.isOrganiser) throw forbidden();
  return me;
}

/** The actor's participant row as a member, or not_found when there is none, it's an invitation not yet answered, or they've left. */
export function memberContext(eventId: string, row: { id: string; role: string; answer: string; leftAt: Date | null } | null | undefined): MemberContext {
  if (!row || row.answer === 'invited' || row.leftAt) throw notFound();
  return { eventId, participantId: row.id, isOrganiser: row.role === 'host' };
}

type Sending = { sendStatus: string; lastSentAt: Date | null; invitedAt: Date };

/**
 * Whether an unanswered invitation may be sent again (review F6): its email failed, it has been sending for too long, or it went
 * out at least ten minutes ago. Sent again, it gets a new link, and the old one stops working.
 */
export function canRetryInvite(row: Sending, now: Date): boolean {
  if (row.sendStatus === 'failed') return true;
  const since = now.getTime() - (row.lastSentAt ?? row.invitedAt).getTime();
  return row.sendStatus === 'pending' ? since > RETRY_AFTER_MS : since >= RESEND_AFTER_MS;
}

/** Whole minutes until an invitation may be sent again, at least 1; 0 when it already may. */
export function minutesUntilResend(row: Sending, now: Date): number {
  if (canRetryInvite(row, now)) return 0;
  const since = now.getTime() - (row.lastSentAt ?? row.invitedAt).getTime();
  return Math.max(1, Math.ceil(((row.sendStatus === 'pending' ? RETRY_AFTER_MS : RESEND_AFTER_MS) - since) / 60_000));
}

/**
 * Who hears about a change to an event (review #1): everyone in it who has an account and hasn't left, so its members and
 * people invited who already have an account (they can see its title, date and place). Not someone invited by email who
 * has no account yet. The person who made the change is among them; a rule that doesn't want them leaves them out.
 */
export async function eventAudience(db: Db, eventId: string): Promise<string[]> {
  const rows = await db.select({ userId: participants.userId }).from(participants)
    .where(and(eq(participants.eventId, eventId), isNull(participants.leftAt), isNotNull(participants.userId)));
  return rows.map(row => row.userId!);
}

/**
 * Refuses with "This event was cancelled." once the organiser has cancelled it. A rule that adds to or changes the event calls it
 * after it has let the actor in, so an outsider still can't tell that an event exists.
 */
export async function mustBeActive(db: Db, eventId: string): Promise<void> {
  const [event] = await db.select({ cancelledAt: events.cancelledAt }).from(events).where(eq(events.id, eventId));
  if (!event) throw notFound();
  if (event.cancelledAt) throw conflict(CANCELLED);
}

/**
 * Cancels an event (review F8): it takes no more answers, invitations, joins, date votes or edits, leaves Coming up and
 * Invitations, and is kept in History marked cancelled. Its bills are untouched: a cancelled trip can still leave one to split.
 * Only the organiser may; cancelling twice changes nothing. Everyone in the event is told in Activity, and by `outbox`.
 */
export async function cancelEvent(db: Db, actor: SessionUser, eventId: string, now = new Date(), outbox?: Notice[]): Promise<void> {
  await db.transaction(async tx => {
    // The event's row first, "for no key update", like every rule that changes what an event is (see deleteEvent).
    const [event] = await tx.select({ title: events.title, cancelledAt: events.cancelledAt }).from(events).where(eq(events.id, eventId)).for('no key update');
    if (!event) throw notFound();
    await requireOrganiser(tx, actor, eventId);
    if (event.cancelledAt) return;
    await tx.update(events).set({ cancelledAt: now, updatedAt: now }).where(eq(events.id, eventId));
    const audience = await eventAudience(tx, eventId);
    await recordActivity(tx, {
      kind: 'event_cancelled', eventId, actorUserId: actor.id, details: { actorName: actor.name, eventTitle: event.title }, to: [actor.id, ...audience],
    }, now);
    outbox?.push({ kind: 'event_cancelled', eventId, actorUserId: actor.id, actorName: actor.name, eventTitle: event.title, to: audience });
  });
}

/** Whether an event's date vote is open, as a column: exactly when it has date options (spec §6.3). */
export const voteOpen = sql<boolean>`exists (select 1 from ${eventDateOptions} o where o.event_id = ${events.id})`;
const organiserAccount = alias(user, 'organiser');

/** How many people are going to an event: who answered Going and is still in it. A number, never names: it is shown to anyone with an invitation. */
export async function goingCount(db: Db, eventId: string): Promise<number> {
  const [{ n }] = await db.select({ n: count() }).from(participants)
    .where(and(eq(participants.eventId, eventId), eq(participants.answer, 'going'), isNull(participants.leftAt)));
  return n;
}

/** A date vote is open exactly when the event has date options (spec §6.3). */
export async function hasDateVote(db: Db, eventId: string): Promise<boolean> {
  const [option] = await db.select({ id: eventDateOptions.id }).from(eventDateOptions).where(eq(eventDateOptions.eventId, eventId)).limit(1);
  return option !== undefined;
}

/** One event as the actor may see it. Invited people who haven't joined see only the basics. */
export async function getEventForUser(db: Db, actor: SessionUser, eventId: string, now = new Date()): Promise<EventView> {
  // The actor's row, the event, its organiser's name and whether a vote is open, in one query.
  const [found] = await db.select({ me: participants, event: events, organiserName: organiserAccount.name, dateVoteOpen: voteOpen })
    .from(participants)
    .innerJoin(events, eq(events.id, participants.eventId))
    .leftJoin(organiserAccount, eq(organiserAccount.id, events.hostId))
    .where(and(eq(participants.eventId, eventId), eq(participants.userId, actor.id), isNull(participants.leftAt)));
  if (!found) throw notFound();
  const { me, event } = found;
  const joined = me.answer !== 'invited';
  const isOrganiser = me.role === 'host';
  const view: EventView = {
    id: event.id,
    title: event.title,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    allDay: event.allDay,
    place: event.location,
    organiserName: found.organiserName ?? '',
    plan: '',
    you: { participantId: me.id, isOrganiser, joined, answer: me.answer as AnswerState, muted: me.mutedAt !== null },
    members: [],
    waitingCount: 0,
    invites: [],
    // Members see the link when the organiser lets them; someone invited who hasn't answered is not a member yet.
    joinToken: isOrganiser || (joined && event.membersCanInvite) ? event.joinToken : null,
    membersCanInvite: event.membersCanInvite,
    dateVoteOpen: Boolean(found.dateVoteOpen),
    cancelled: event.cancelledAt !== null,
    ended: !found.dateVoteOpen && isPastEvent(event, now),
    albumUrl: null,
    answerBy: event.answerBy,
  };
  if (!joined) return view;
  view.albumUrl = event.albumUrl;

  view.plan = event.description;
  const rank: Record<Answer, number> = { going: 0, maybe: 1, declined: 2 };
  const [members, waiting] = await Promise.all([
    listMembers(db, eventId, 'answered'),
    db.select().from(participants)
      .where(and(eq(participants.eventId, eventId), eq(participants.role, 'guest'), eq(participants.answer, 'invited'), isNull(participants.leftAt)))
      .orderBy(asc(participants.invitedAt), asc(participants.id)),
  ]);
  view.members = members.sort((a, b) => rank[a.answer] - rank[b.answer]);
  view.waitingCount = waiting.length;
  if (isOrganiser) {
    view.invites = waiting.map(row => ({
      participantId: row.id,
      email: row.email,
      sendStatus: row.sendStatus as PendingInvite['sendStatus'],
      canRetry: canRetryInvite(row, now),
    }));
  }
  return view;
}

/**
 * Which of the actor's events a page shows: `current` is invitations and what isn't over yet (Home, Events, Activity),
 * `past` is History, and `all` is both. Each page reads only its own.
 */
export type EventScope = 'all' | 'current' | 'past';

/**
 * The actor's events (spec §5): invitations not yet joined, whatever their date, since bills are often split
 * after the event; then upcoming and past ones they've joined. `pastShown` is how many of the most recent past events to list
 * (History's "Show older" raises it); it is kept between 1 and PAST_MAX.
 */
export async function listEventsForUser(
  db: Db, actor: SessionUser, now = new Date(), scope: EventScope = 'all', pastShown: number = PAST_SHOWN,
): Promise<EventLists> {
  const shown = Math.min(Math.max(Math.trunc(pastShown) || PAST_SHOWN, 1), PAST_MAX);
  const memberCount = sql<number>`(select count(*)::int from ${participants} p2 where p2.event_id = ${events.id} and p2.answer = 'going' and p2.left_at is null)`;
  const endOrStart = sql`coalesce(${events.endsAt}, ${events.startsAt})`;
  // Over, as isPast below: it ended (or started) before today began in Malaysia, and its date isn't being voted on.
  const over = sql`(not ${voteOpen} and ${endOrStart} < ${startOfMalaysiaDay(now)})`;
  // A cancelled event isn't coming up and isn't an invitation to answer; it is History's, whenever it was to be (review F8).
  const inScope = scope === 'current' ? and(isNull(events.cancelledAt), sql`(${participants.answer} = 'invited' or not ${over})`)
    : scope === 'past' ? and(inArray(participants.answer, ['going', 'maybe']), or(over, isNotNull(events.cancelledAt)))
    : undefined;
  const query = db
    .select({
      id: events.id, title: events.title, startsAt: events.startsAt, endsAt: events.endsAt, allDay: events.allDay,
      place: events.location, answer: participants.answer, role: participants.role, memberCount, dateVoteOpen: voteOpen, cancelledAt: events.cancelledAt,
    })
    .from(participants)
    .innerJoin(events, eq(events.id, participants.eventId))
    .where(and(eq(participants.userId, actor.id), isNull(participants.leftAt), inScope));
  // History shows the most recent past events, so only those (and one more, to know whether any are hidden) are read.
  const rows = scope === 'past'
    ? await query.orderBy(desc(endOrStart), desc(events.startsAt), asc(events.id)).limit(shown + 1)
    : await query.orderBy(asc(events.startsAt), asc(events.id));

  const tile = (r: (typeof rows)[number]): EventTile => ({
    id: r.id, title: r.title, startsAt: r.startsAt, endsAt: r.endsAt, allDay: r.allDay, place: r.place,
    memberCount: Number(r.memberCount), isOrganiser: r.role === 'host', answer: r.answer as AnswerState,
    dateVoteOpen: Boolean(r.dateVoteOpen), cancelled: r.cancelledAt !== null,
  });
  const invitations = rows.filter(r => r.answer === 'invited' && r.cancelledAt === null).map(tile);
  // While the date is being voted on, the stored date is only a guess: the event stays upcoming, so people can
  // find it to vote, until a date is picked (spec §6.3).
  const isPast = (r: (typeof rows)[number]) => !r.dateVoteOpen && isPastEvent(r, now);
  // An event that started earlier but hasn't ended yet, like a trip, is still upcoming (spec §6.4).
  // Everything you've answered, Can't go included, so you can change your mind (spec §6.1).
  const upcoming = rows.filter(r => r.answer !== 'invited' && r.cancelledAt === null && !isPast(r)).map(tile);
  // Most recent first, by when each ended.
  const endOf = (e: EventTile) => (e.endsAt ?? e.startsAt).getTime();
  // History keeps the events you went to, or might have: Going and Maybe.
  const allPast = rows.filter(r => (r.answer === 'going' || r.answer === 'maybe') && (r.cancelledAt !== null || isPast(r))).map(tile)
    .sort((a, b) => endOf(b) - endOf(a) || b.startsAt.getTime() - a.startsAt.getTime());
  return { invitations, upcoming, past: allPast.slice(0, shown), olderPastHidden: allPast.length > shown };
}

/**
 * Answers an event Going, Maybe or Can't go (spec §6.2.1). Answers can change at any time, even after the
 * event; the organiser is always going. Answering the same again changes nothing.
 */
export async function setAnswer(db: Db, actor: SessionUser, eventId: string, answer: Answer, now = new Date()): Promise<void> {
  const row = await myRow(db, actor, eventId);
  if (!row || row.leftAt) throw notFound();
  const [event] = await db.select({ title: events.title, hostId: events.hostId, cancelledAt: events.cancelledAt }).from(events).where(eq(events.id, eventId));
  if (!event) throw notFound();
  if (event.cancelledAt) throw conflict(CANCELLED);
  if (row.role === 'host') throw conflict("You're organising, so you're always going.");
  if (row.answer === answer) return;
  await db.transaction(async tx => {
    // Read the answer again under a lock: a double tap sends the same answer twice at once, and only the first may
    // change anything or write a line. The second sees what the first saved, so it does nothing, or is a change.
    // The lock is "for no key update", not "for update": it still makes the second tap wait, but a row that only points at
    // this person (a bill they paid, their entry on one) needn't. With "for update" such a row, added by a rule that holds
    // the event's row, would wait for this while the line below waits for the event's row, and Postgres would end one of
    // the two with "deadlock detected".
    const [current] = await tx.select({ answer: participants.answer, leftAt: participants.leftAt }).from(participants).where(eq(participants.id, row.id)).for('no key update');
    // Someone who left a moment ago can't answer: they're no longer in the event.
    if (!current || current.leftAt) throw notFound();
    if (current.answer === answer) return;
    await tx.update(participants).set({ answer, answeredAt: now }).where(eq(participants.id, row.id));
    await recordActivity(tx, {
      kind: 'answered', eventId, actorUserId: actor.id,
      details: { actorName: actor.name, eventTitle: event.title, answer, previous: current.answer as AnswerState },
      to: [actor.id, event.hostId],
    }, now);
  });
}

/**
 * Mutes an event for the actor alone, or lets it through again. A muted event sends them none of its chatter: no emails about a
 * date picked, a change, an update or the day before, and its notifications arrive already read (see `QUIET_WHEN_MUTED` in
 * activity.ts and `QUIET_NOTICES` in notify.ts for what that covers). It still shows in Notifications, and money they owe, a
 * cancellation and a change of organiser still reach them. What anyone else sees or is sent never changes. Muting twice is fine.
 */
export async function setMuted(db: Db, actor: SessionUser, eventId: string, muted: boolean, now = new Date()): Promise<{ muted: boolean }> {
  const row = await myRow(db, actor, eventId);
  const me = memberContext(eventId, row);
  if ((row?.mutedAt != null) !== muted) {
    await db.update(participants).set({ mutedAt: muted ? now : null }).where(eq(participants.id, me.participantId));
  }
  return { muted };
}

/**
 * Deletes an event for everyone, with its invitations, bills, receipt photos and shares. Only the organiser
 * may. It is refused while money is still owed on a closed bill, so nobody's debt quietly disappears.
 */
export async function deleteEvent(db: Db, actor: SessionUser, eventId: string): Promise<void> {
  await db.transaction(async tx => {
    // Every lock here is "for no key update", never "for update". The stronger one also stops anything that merely points
    // at the row, and a change in the event does that: it holds a bill or a person, then writes an Activity line naming the
    // event. With "for update" on the event, that line waits for this, while this waits for the bill or the person, and
    // Postgres ends one of the two with "deadlock detected". "No key update" still keeps out everything that changes these
    // rows. The order is the event, then its people, then its bills.
    const [event] = await tx.select({ id: events.id }).from(events).where(eq(events.id, eventId)).for('no key update');
    if (!event) throw notFound();
    await requireOrganiser(tx, actor, eventId);
    // Hold every person before the delete below. That delete takes the event's row at the strongest level, as any delete
    // does, and takes each person's row with it, so left alone it would wait for someone changing their answer while
    // holding the event's row, which the line that person is about to write needs. Held here first, it waits at the weaker level.
    await tx.select({ id: participants.id }).from(participants).where(eq(participants.eventId, eventId)).for('no key update');
    // Hold every bill, so none can close (and create new debts) while the event is being deleted.
    await tx.select({ id: bills.id }).from(bills).where(eq(bills.eventId, eventId)).for('no key update');
    const [{ n }] = await tx.select({ n: count() }).from(billShares)
      .innerJoin(bills, eq(bills.id, billShares.billId))
      .where(and(eq(bills.eventId, eventId), ne(billShares.paymentStatus, 'paid')));
    if (n > 0) throw conflict('Money is still owed on a bill here. Settle up first, then delete the event.');
    await tx.delete(events).where(eq(events.id, eventId));
  });
}
