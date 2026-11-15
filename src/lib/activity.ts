import { and, desc, eq, lt } from 'drizzle-orm';
import type { Db } from './db/client';
import { activity, events, participants } from './db/schema';
import type { Answer, AnswerState } from './events';
import { notFound } from './errors';
import type { SessionUser } from './session';

/**
 * Activity (spec §6.6): each action writes one line per person who should see it ("fan-out"), in the same
 * transaction as the action, so an action refused or rolled back leaves no line. Lines carry the names, titles
 * and amounts as they were at the time; `activity-copy.ts` words them from the viewer's side.
 */

export type ActivityKind =
  | 'event_created' | 'event_edited' | 'answered' | 'invited' | 'link_reset'
  | 'date_option_added' | 'date_option_removed' | 'date_picked'
  | 'bill_added' | 'bill_edited' | 'bill_deleted'
  | 'meal_entered' | 'meal_entered_for' | 'meal_approved' | 'meal_sent_back' | 'guest_added'
  | 'removed_from_bill' | 'put_back' | 'bill_closed' | 'bill_reopened'
  | 'said_paid' | 'payment_confirmed' | 'marked_paid' | 'not_yet' | 'payment_undone'
  | 'reminded' | 'auto_reminder';

/** The kinds about bills and payments (the rest are about events). */
export const BILL_KINDS = [
  'bill_added', 'bill_edited', 'bill_deleted', 'meal_entered', 'meal_entered_for', 'meal_approved', 'meal_sent_back',
  'guest_added', 'removed_from_bill', 'put_back', 'bill_closed', 'bill_reopened', 'said_paid', 'payment_confirmed',
  'marked_paid', 'not_yet', 'payment_undone', 'reminded', 'auto_reminder',
] as const satisfies readonly ActivityKind[];

/** What a line shows. Every field is optional; each kind uses the ones it needs. */
export interface ActivityDetails {
  /** The actor's name at the time. */
  actorName?: string;
  eventTitle?: string;
  billDescription?: string;
  /** The member the action is about; null or absent for someone not on Kaboom. */
  subjectUserId?: string | null;
  /** The name of the person the action is about, member or not. */
  subjectName?: string;
  payerName?: string;
  /** On a bill's lines: the payer's account, so a line can tell the payer's own steps from the organiser's. */
  payerUserId?: string | null;
  amountSen?: number;
  answer?: Answer;
  /** The answer before; 'invited' for a first answer. */
  previous?: AnswerState;
  via?: 'link';
  /** How many people were invited. */
  count?: number;
  /** A date, written as Kaboom writes event times. */
  when?: string;
  note?: string | null;
  changes?: { field: string; from?: string; to?: string }[];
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
}

/** Writes one line for each distinct recipient. With nobody to tell, it writes nothing. */
export async function recordActivity(db: Db, entry: ActivityEntry, now = new Date()): Promise<void> {
  const recipients = [...new Set(entry.to.filter((id): id is string => typeof id === 'string' && id !== ''))];
  if (recipients.length === 0) return;
  await db.insert(activity).values(recipients.map(userId => ({
    userId,
    eventId: entry.eventId,
    billId: entry.billId ?? null,
    actorUserId: entry.actorUserId,
    kind: entry.kind,
    details: { ...entry.details, ...entry.perRecipient?.[userId] } as Record<string, unknown>,
    createdAt: now,
  })));
}

/** The actor's log, newest first, 50 lines at a time; `before` continues below a line's id. */
export async function listActivity(
  db: Db,
  actor: SessionUser,
  opts: { before?: number; limit?: number } = {},
): Promise<{ rows: ActivityRow[]; hasOlder: boolean }> {
  const limit = opts.limit ?? 50;
  const found = await db.select().from(activity)
    .where(and(eq(activity.userId, actor.id), opts.before === undefined ? undefined : lt(activity.id, opts.before)))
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
  }));
  return { rows, hasOlder: found.length > limit };
}

/** The organiser of an event: the person who sees its changes. */
export async function hostOf(db: Db, eventId: string): Promise<string> {
  const [event] = await db.select({ hostId: events.hostId }).from(events).where(eq(events.id, eventId));
  if (!event) throw notFound();
  return event.hostId;
}

/** The account behind someone in an event, or null for an invitation nobody has taken yet. */
export async function userOfParticipant(db: Db, participantId: string): Promise<string | null> {
  const [row] = await db.select({ userId: participants.userId }).from(participants).where(eq(participants.id, participantId));
  return row?.userId ?? null;
}
