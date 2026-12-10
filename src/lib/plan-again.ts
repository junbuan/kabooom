import { and, asc, eq, inArray, isNotNull, isNull, ne } from 'drizzle-orm';
import type { Db } from './db/client';
import { participants, user } from './db/schema';
import { formatEventWhen, parseMalaysiaDateTime, whenFields } from './datetime';
import { RuleError } from './errors';
import { emptyEventForm, eventFormValues, type EventFormValues } from './event-form';
import { getEventForUser, requireOrganiser } from './events';
import { inviteByEmail, MAX_ADDRESSES, type InviteDeps } from './invites';
import type { SessionUser } from './session';

/**
 * Plan again (review suggestion 8): a new event that starts as a copy of one you were in: its name, place, plan and times, with a
 * date to pick (next week, next month, or your own), and, for the organiser of the old one, a box to invite the same people.
 * Nothing is created until the person sends the form, and nobody is emailed unless they tick the box.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Whether `text` is a real calendar date written `YYYY-MM-DD`. */
export function isYmd(text: string): boolean {
  const found = YMD.exec(text);
  if (!found) return false;
  const [y, m, d] = [Number(found[1]), Number(found[2]), Number(found[3])];
  const at = new Date(Date.UTC(y, m - 1, d));
  return at.getUTCFullYear() === y && at.getUTCMonth() === m - 1 && at.getUTCDate() === d;
}

const toDate = (ymd: string): Date => { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const toYmd = (at: Date): string => at.toISOString().slice(0, 10);

/** A date some days on (or before, when negative). */
export function addDays(ymd: string, days: number): string {
  return toYmd(new Date(toDate(ymd).getTime() + days * DAY_MS));
}

/** A date some months on, on the same day of the month, or the last day of a month that is too short: 31 Jan + 1 month is 28 Feb (29 in a leap year). */
export function addMonths(ymd: string, months: number): string {
  const at = toDate(ymd);
  const first = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return toYmd(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(at.getUTCDate(), lastDay))));
}

/** How many days later `to` is than `from`. */
export function daysBetween(from: string, to: string): number {
  return Math.round((toDate(to).getTime() - toDate(from).getTime()) / DAY_MS);
}

/**
 * The next dates to offer for doing it again: the same day of the week as before, and the same day of the month, each the first
 * one after today. Counted on from the old date, so "weekly" stays on its weekday and "monthly" on its day of the month.
 */
export function suggestDates(oldStart: string, today: string): { weekly: string; monthly: string } {
  const weeks = Math.max(1, Math.floor(daysBetween(oldStart, today) / 7) + 1);
  const weekly = addDays(oldStart, weeks * 7);
  let months = 1;
  while (addMonths(oldStart, months) <= today && months < 1200) months++;
  return { weekly, monthly: addMonths(oldStart, months) };
}

/** The form with a new start date, and an end date as many days after it as the old event's end was after its start (none for a one-day event). */
export function withDate(values: EventFormValues, newStart: string, spanDays: number): EventFormValues {
  return { ...values, startDate: newStart, endDate: spanDays > 0 ? addDays(newStart, spanDays) : '' };
}

export interface PlanAgain {
  from: { id: string; title: string };
  /** The form as it starts: the old event's words and times, and the date if one was picked. */
  values: EventFormValues;
  suggestions: { kind: 'weekly' | 'monthly'; date: string; label: string }[];
  /** For the old event's organiser: who could be invited again, by name (never address). Empty for anyone else. */
  people: string[];
  /** How many people that is in all: `people` shows at most one invitation round's worth. */
  peopleTotal: number;
}

/** Whom "invite the same people" would reach: those who were Going or Maybe, still in the old event, with an account, in the order they came. */
async function sameCrowd(db: Db, actor: SessionUser, fromEventId: string): Promise<{ name: string; email: string }[]> {
  return db.select({ name: user.name, email: participants.email }).from(participants)
    .innerJoin(user, eq(user.id, participants.userId))
    .where(and(
      eq(participants.eventId, fromEventId), inArray(participants.answer, ['going', 'maybe']), isNull(participants.leftAt),
      isNotNull(participants.userId), ne(participants.userId, actor.id),
    ))
    .orderBy(asc(participants.invitedAt), asc(participants.id));
}

/**
 * What "Plan again" needs for an event the actor was in: null when there is no such event, they aren't in it, or it isn't one to copy
 * (their answer is still pending). `on` is a date they picked from the suggestions; anything that isn't a date is ignored.
 */
export async function planAgain(db: Db, actor: SessionUser, fromEventId: string, on: string | null, now = new Date()): Promise<PlanAgain | null> {
  let event;
  try {
    event = await getEventForUser(db, actor, fromEventId, now);
  } catch (error) {
    if (error instanceof RuleError) return null;
    throw error;
  }
  if (!event.you.joined) return null;
  const old = eventFormValues({ ...event, plan: event.plan });
  const base: EventFormValues = { ...emptyEventForm(), title: old.title, place: old.place, plan: old.plan, startTime: old.startTime, endTime: old.endTime };
  const today = whenFields({ startsAt: now, endsAt: null, allDay: true }).startDate;
  const next = suggestDates(old.startDate, today);
  const label = (date: string) => formatEventWhen({ startsAt: parseMalaysiaDateTime(date, '00:00')!, endsAt: null, allDay: true }, now);
  const picked = on !== null && isYmd(on) ? on : null;
  // The old end date only says how long it ran; the new one follows the new start.
  const span = old.endDate !== '' ? daysBetween(old.startDate, old.endDate) : 0;
  const crowd = event.you.isOrganiser ? await sameCrowd(db, actor, fromEventId) : [];
  return {
    from: { id: event.id, title: event.title },
    values: picked ? withDate(base, picked, span) : base,
    suggestions: [
      { kind: 'weekly', date: next.weekly, label: `Same day next week: ${label(next.weekly)}` },
      { kind: 'monthly', date: next.monthly, label: `Same day next month: ${label(next.monthly)}` },
    ],
    people: crowd.slice(0, MAX_ADDRESSES).map(person => person.name),
    peopleTotal: crowd.length,
  };
}

/**
 * Invites the people from the old event to the new one, by email, as "Send invitations" would: those who were Going or Maybe, still
 * in the old event, up to one round's worth (20). Only the old event's organiser may, and only into an event they organise. Returns
 * how many invitations went out; people already invited or in it, and anything over a limit, are counted out.
 */
export async function inviteSamePeople(deps: InviteDeps, actor: SessionUser, newEventId: string, fromEventId: string, now = new Date()): Promise<number> {
  await requireOrganiser(deps.db, actor, fromEventId);
  const crowd = (await sameCrowd(deps.db, actor, fromEventId)).slice(0, MAX_ADDRESSES);
  if (crowd.length === 0) return 0;
  const outcomes = await inviteByEmail(deps, actor, newEventId, crowd.map(person => person.email).join('\n'), now);
  return outcomes.filter(outcome => outcome.result === 'invited').length;
}

/** "Fariq, Mei and 4 others": a few names and a count, for a line that says who would be invited. */
export function peopleLine(names: readonly string[], total: number): string {
  const shown = names.slice(0, 3);
  const others = total - shown.length;
  if (others > 0) return `${shown.join(', ')} and ${others} ${others === 1 ? 'other' : 'others'}`;
  if (shown.length <= 1) return shown.join('');
  return `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`;
}
