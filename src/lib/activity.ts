import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, sql } from 'drizzle-orm';
import type { Db } from './db/client';
import { activity, participants } from './db/schema';
import type { Answer, AnswerState } from './events';
import type { SessionUser } from './session';

/**
 * Notifications (spec §6.6, once called Activity): each action writes one line per person who should see it ("fan-out"), in the
 * same transaction as the action, so an action refused or rolled back leaves no line. Lines carry the names, titles
 * and amounts as they were at the time; `activity-copy.ts` words them from the viewer's side. A line is new until its person
 * has seen it (`readAt`); what they did themselves is never new.
 */

export type ActivityKind =
  | 'event_created' | 'event_edited' | 'event_cancelled' | 'organiser_changed' | 'answered' | 'invited' | 'link_reset'
  | 'left_event' | 'removed_from_event' | 'auto_removed'
  | 'date_option_added' | 'date_option_removed' | 'date_picked'
  | 'bill_added' | 'bill_edited' | 'bill_deleted'
  | 'meal_entered' | 'meal_entered_for' | 'meal_approved' | 'meal_sent_back' | 'guest_added'
  | 'removed_from_bill' | 'put_back' | 'bill_closed' | 'bill_reopened'
  | 'said_paid' | 'payment_confirmed' | 'marked_paid' | 'not_yet' | 'payment_undone'
  | 'reminded' | 'auto_reminder' | 'event_reminder' | 'update_posted' | 'photos_linked';

/** What a line shows. Every field is optional; each kind uses the ones it needs. */
export interface ActivityDetails {
  /** The actor's name at the time. */
  actorName?: string;
  eventTitle?: string;
  billDescription?: string;
  /** The member the action is about; null or absent for someone not on Kabooom. */
  subjectUserId?: string | null;
  /** The name of the person the action is about, member or not. */
  subjectName?: string;
  payerName?: string;
  /** On a bill's lines: the payer's account, so a line can tell the payer's own steps from the organiser's. */
  payerUserId?: string | null;
  amountSen?: number;
  /** On a bill's lines, when the bill isn't in ringgit: its currency code. Absent for ringgit, so old lines read as ringgit. */
  currency?: string;
  /** On a line about a bill in another currency, the total in that currency's smallest unit; `amountSen` stays ringgit. */
  foreignAmount?: number;
  answer?: Answer;
  /** The answer before; 'invited' for a first answer. */
  previous?: AnswerState;
  via?: 'link';
  /** How many people were invited. */
  count?: number;
  /** A date, written as Kabooom writes event times. */
  when?: string;
  note?: string | null;
  /** What was edited, from and to. A change of payer notes both accounts too, so a name can be taken out when its account is deleted. */
  changes?: { field: string; from?: string; to?: string; fromUserId?: string | null; toUserId?: string | null }[];
  /** On a closed bill: what this recipient owes, if anything. */
  yourShareSen?: number;
  /** On a closed bill: how many people still owe, and how much, not counting the payer. */
  owingCount?: number;
  owingSen?: number;
}

export interface ActivityEntry {
  kind: ActivityKind;
  eventId: string | null;
  billId?: string | null;
  actorUserId: string | null;
  details: ActivityDetails;
  /** Who sees the line: one row each. Repeats, nulls and blanks are dropped. */
  to: (string | null | undefined)[];
  /** Extra details for particular recipients, such as their own share. */
  perRecipient?: Record<string, Partial<ActivityDetails>>;
}

export interface ActivityRow {
  id: number;
  kind: ActivityKind;
  eventId: string | null;
  billId: string | null;
  actorUserId: string | null;
  details: ActivityDetails;
  createdAt: Date;
  /** When the person saw it; null while it is new. */
  readAt: Date | null;
}

/**
 * What a muted event stops flagging as new: the chatter about it. Money (a bill closed, a payment, a meal sent back, a reminder
 * to pay), a cancellation, a change of organiser and being taken out of it still count as new. Anything not listed here counts,
 * so a kind added later is heard until someone decides it is chatter.
 */
export const QUIET_WHEN_MUTED: ReadonlySet<ActivityKind> = new Set<ActivityKind>([
  'event_created', 'event_edited', 'answered', 'invited', 'link_reset', 'left_event',
  'date_option_added', 'date_option_removed', 'date_picked',
  'bill_added', 'bill_edited', 'bill_deleted', 'bill_reopened',
  'meal_entered', 'meal_entered_for', 'meal_approved', 'guest_added', 'removed_from_bill', 'put_back',
  'event_reminder', 'update_posted', 'photos_linked',
]);

/**
 * Writes one line for each distinct recipient. With nobody to tell, it writes nothing. A line about what the recipient did
 * themselves is written already read: it is there to look back on, not to notify. So is a line of chatter about an event the
 * recipient has muted: it is listed, but nothing counts it as new.
 */
export async function recordActivity(db: Db, entry: ActivityEntry, now = new Date()): Promise<void> {
  const recipients = [...new Set(entry.to.filter((id): id is string => typeof id === 'string' && id !== ''))];
  if (recipients.length === 0) return;
  const muted = entry.eventId && QUIET_WHEN_MUTED.has(entry.kind)
    ? new Set((await db.select({ userId: participants.userId }).from(participants)
      .where(and(eq(participants.eventId, entry.eventId), inArray(participants.userId, recipients), isNotNull(participants.mutedAt))))
      .map(row => row.userId))
    : new Set<string | null>();
  await db.insert(activity).values(recipients.map(userId => ({
    userId,
    eventId: entry.eventId,
    billId: entry.billId ?? null,
    actorUserId: entry.actorUserId,
    kind: entry.kind,
    details: { ...entry.details, ...entry.perRecipient?.[userId] } as Record<string, unknown>,
    createdAt: now,
    readAt: userId === entry.actorUserId || muted.has(userId) ? now : null,
  })));
}

/**
 * The actor's lines, newest first, 50 at a time; `before` continues below a line's id. With `othersOnly`, what the actor did
 * themselves is left out: that is what Notifications shows, and "Show what I did too" adds it back.
 */
export async function listActivity(
  db: Db,
  actor: SessionUser,
  opts: { before?: number; limit?: number; othersOnly?: boolean } = {},
): Promise<{ rows: ActivityRow[]; hasOlder: boolean }> {
  const limit = opts.limit ?? 50;
  const found = await db.select().from(activity)
    .where(and(
      eq(activity.userId, actor.id),
      opts.before === undefined ? undefined : lt(activity.id, opts.before),
      opts.othersOnly ? sql`${activity.actorUserId} is distinct from ${activity.userId}` : undefined,
    ))
    .orderBy(desc(activity.id))
    .limit(limit + 1);
  const rows = found.slice(0, limit).map(row => ({
    id: row.id,
    kind: row.kind as ActivityKind,
    eventId: row.eventId,
    billId: row.billId,
    actorUserId: row.actorUserId,
    details: row.details as ActivityDetails,
    createdAt: row.createdAt,
    readAt: row.readAt,
  }));
  return { rows, hasOlder: found.length > limit };
}

/** The most the nav ever counts: past this it says "9+" anyway, and the count stops reading rows. */
export const UNREAD_COUNT_CAP = 100;

/** How many notifications the person hasn't seen, up to `UNREAD_COUNT_CAP`. Every page asks, so it reads only the unread index. */
export async function countUnread(db: Db, userId: string): Promise<number> {
  const unread = db.select({ id: activity.id }).from(activity)
    .where(and(eq(activity.userId, userId), isNull(activity.readAt)))
    .limit(UNREAD_COUNT_CAP)
    .as('unread');
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(unread);
  return row?.n ?? 0;
}

/**
 * Marks the person's new notifications as seen, from line `from` to line `to` (the oldest and the newest the page showed): one
 * that arrived while they were looking stays new, and so does one on an older page they haven't opened. Returns how many it
 * marked. Only ever touches their own lines.
 */
export async function markRead(db: Db, userId: string, range: { from: number; to: number }, now = new Date()): Promise<number> {
  const marked = await db.update(activity).set({ readAt: now })
    .where(and(eq(activity.userId, userId), isNull(activity.readAt), gte(activity.id, range.from), lte(activity.id, range.to)))
    .returning({ id: activity.id });
  return marked.length;
}

/** The account behind someone in an event, or null for an invitation nobody has taken yet. */
export async function userOfParticipant(db: Db, participantId: string): Promise<string | null> {
  const [row] = await db.select({ userId: participants.userId }).from(participants).where(eq(participants.id, participantId));
  return row?.userId ?? null;
}
