import type { ActivityDetails, ActivityKind, ActivityRow } from './activity';
import { formatMinor, isSupportedCurrency } from './currency';
import { formatEventWhen, formatTime, startOfMalaysiaDay } from './datetime';
import type { Answer, AnswerState } from './events';
import type { IconName } from './icons';
import { formatAmount } from './money';
import type { TodoItem } from './todo';

/**
 * How Activity words each line and to-do (spec §6.5, §6.6), from the viewer's side: "You" for what you did,
 * "you" or "your" for what's about you, and names otherwise. It never assumes anyone's pronouns.
 */

const ANSWER: Record<Answer, string> = { going: 'Going', maybe: 'Maybe', declined: "Can't go" };
const answerText = (answer: AnswerState | undefined) => (answer && answer !== 'invited' ? ANSWER[answer] : '');
const money = (sen: number | undefined) => formatAmount(sen ?? 0);
/**
 * A meal's amount in the bill's own currency. A line with no currency (written before bills had one) reads as ringgit,
 * and so does one naming a currency Kabooom no longer lists, rather than failing to show the page.
 */
const own = (d: ActivityDetails) => (d.currency && isSupportedCurrency(d.currency) ? formatMinor(d.amountSen ?? 0, d.currency) : money(d.amountSen));
const possessive = (name: string) => `${name}'s`;

/** What a change's field is called in a line. */
const FIELD: Record<string, string> = { title: 'name', description: 'name', when: 'date', place: 'place', total: 'total', split: 'split', payer: 'paid by', ringgit: 'in ringgit', service: 'service charge', tax: 'tax', answerBy: 'answer-by date' };

function changesText(changes: ActivityDetails['changes']): string {
  return (changes ?? []).map(change => {
    if (change.field === 'plan') return 'plan updated';
    if (change.field === 'photo') return `receipt photo ${change.to}`;
    // Split by item: `to` is already a phrase ("split by item (7 items)", "items changed").
    if (change.field === 'items') return change.to ?? 'items changed';
    return `${FIELD[change.field] ?? change.field} ${change.from} → ${change.to}`;
  }).join('; ');
}

/** The picture a notification wears, by what it is about: the event, its people, a bill or meal, money, or a reminder. */
export function activityIcon(kind: ActivityKind): IconName {
  switch (kind) {
    case 'event_created': case 'event_edited': case 'event_cancelled': case 'organiser_changed': case 'link_reset':
    case 'date_option_added': case 'date_option_removed': case 'date_picked':
      return 'calendar';
    case 'answered': case 'invited': case 'left_event': case 'removed_from_event': case 'auto_removed':
      return 'users';
    case 'bill_added': case 'bill_edited': case 'bill_deleted': case 'meal_entered': case 'meal_entered_for': case 'meal_approved':
    case 'meal_sent_back': case 'guest_added': case 'removed_from_bill': case 'put_back': case 'bill_closed': case 'bill_reopened':
      return 'receipt';
    case 'said_paid': case 'payment_confirmed': case 'marked_paid': case 'not_yet': case 'payment_undone':
      return 'banknote';
    case 'reminded': case 'auto_reminder': case 'event_reminder':
      return 'clock';
    case 'update_posted':
      return 'message';
    case 'photos_linked':
      return 'calendar';
  }
}

/** One notification's words. */
export function activityText(row: ActivityRow, viewerId: string): string {
  const d = row.details;
  const byYou = row.actorUserId !== null && row.actorUserId === viewerId;
  // Their name as it was. A line from someone whose account is gone keeps it; only Kabooom's own lines have none.
  const actor = byYou ? 'You' : (d.actorName || (row.actorUserId === null ? 'Kabooom' : 'Someone'));
  const aboutYou = d.subjectUserId != null && d.subjectUserId === viewerId;
  const self = row.actorUserId !== null && d.subjectUserId === row.actorUserId;
  const subject = d.subjectName ?? '';
  // "Fariq's meal", "your meal", or the actor's own.
  const whose = aboutYou ? 'your' : possessive(subject);
  const event = d.eventTitle ?? '';
  const bill = d.billDescription ?? '';

  switch (row.kind) {
    case 'event_created':
      return `${actor} created ${event}.`;
    case 'event_edited':
      return `${actor} changed ${event}: ${changesText(d.changes)}.`;
    case 'event_cancelled':
      return `${actor} cancelled ${event}.`;
    case 'organiser_changed':
      return byYou ? `You made ${subject} the organiser of ${event}.` : aboutYou ? `${actor} made you the organiser of ${event}.` : `${actor} made ${subject} the organiser of ${event}.`;
    case 'answered': {
      const link = d.via === 'link' ? ' through the invite link' : '';
      if (d.previous === 'invited' || d.previous === undefined) {
        // Saying Can't go isn't joining.
        if (d.answer === 'declined') return `${actor} answered Can't go for ${event}${link}.`;
        return `${actor} joined ${event}${link}: ${answerText(d.answer)}.`;
      }
      return byYou
        ? `You changed your answer for ${event} to ${answerText(d.answer)}.`
        : `${actor} changed from ${answerText(d.previous)} to ${answerText(d.answer)} for ${event}.`;
    }
    case 'invited': {
      if (!byYou) return `${actor} invited you to ${event}.`;
      const count = d.count ?? 0;
      return `You invited ${count} ${count === 1 ? 'person' : 'people'} to ${event}.`;
    }
    case 'link_reset':
      return `${actor} made a new invite link for ${event}.`;
    case 'left_event':
      return `${actor} left ${event}.`;
    case 'removed_from_event':
      return byYou ? `You removed ${subject} from ${event}.` : aboutYou ? `${actor} removed you from ${event}.` : `${actor} removed ${subject} from ${event}.`;
    case 'auto_removed':
      return aboutYou
        ? `You were taken off ${event}: you said Can't go, and its day has come.`
        : `${subject} was taken off ${event}: they said Can't go, and its day has come.`;
    case 'date_option_added':
      return `${actor} added ${d.when} to the date vote for ${event}.`;
    case 'date_option_removed':
      return `${actor} removed ${d.when} from the date vote for ${event}.`;
    case 'date_picked':
      return `${actor} set the date of ${event} to ${d.when}.`;
    case 'bill_added': {
      const both = d.currency && d.foreignAmount !== undefined && isSupportedCurrency(d.currency)
        ? `${formatMinor(d.foreignAmount, d.currency)} · ${money(d.amountSen)}`
        : money(d.amountSen);
      return `${actor} added ${bill} (${both}) to ${event}.`;
    }
    case 'bill_edited':
      return `${actor} changed ${bill}: ${changesText(d.changes)}.`;
    case 'bill_deleted':
      return `${actor} deleted ${bill} from ${event}.`;
    case 'meal_entered':
      return byYou ? `You entered ${own(d)} for your meal on ${bill}.` : `${actor} entered a meal of ${own(d)} on ${bill}.`;
    case 'meal_entered_for':
      return `${actor} entered ${whose} meal on ${bill}: ${own(d)}.`;
    case 'meal_approved':
      return `${actor} approved ${whose} meal on ${bill}: ${own(d)}.`;
    case 'meal_sent_back':
      return `${actor} sent ${whose} meal on ${bill} back${d.note ? `: "${d.note}"` : '.'}`;
    case 'guest_added':
      return d.amountSen === undefined ? `${actor} added ${subject} to ${bill}.` : `${actor} added ${subject} to ${bill} with ${own(d)}.`;
    case 'removed_from_bill':
      return `${actor} marked ${self && byYou ? 'yourself' : aboutYou ? 'you' : subject} as not on ${bill}.`;
    case 'put_back':
      return `${actor} put ${self && byYou ? 'yourself' : aboutYou ? 'you' : subject} back on ${bill}.`;
    case 'bill_closed': {
      if (d.yourShareSen !== undefined) return `${actor} closed ${bill}: your share is ${money(d.yourShareSen)}.`;
      const owing = d.owingCount ?? 0;
      if (owing === 0) return `${actor} closed ${bill}: nobody owes anything.`;
      return `${actor} closed ${bill}: ${owing} ${owing === 1 ? 'person owes' : 'people owe'} ${money(d.owingSen)}.`;
    }
    case 'bill_reopened':
      return `${actor} reopened ${bill}. The shares will be worked out again when it closes.`;
    case 'said_paid':
      return byYou
        ? `You told ${d.payerName} you paid ${money(d.amountSen)} for ${bill}.`
        : `${actor} marked ${money(d.amountSen)} for ${bill} as paid to you.`;
    case 'payment_confirmed':
      return `${actor} confirmed ${whose} ${money(d.amountSen)} for ${bill}.`;
    case 'marked_paid':
      return `${actor} marked ${whose} ${money(d.amountSen)} for ${bill} as paid.`;
    case 'not_yet':
      // The organiser can press Not yet for money owed to someone else: then it mustn't say they were waiting for it.
      // Lines written before the payer was stored were all worded as the payer's.
      if (d.payerUserId != null && d.payerUserId !== row.actorUserId) {
        return `${actor} marked ${whose} ${money(d.amountSen)} for ${bill} as not received yet.`;
      }
      return byYou
        ? `You haven't received ${whose} ${money(d.amountSen)} for ${bill} yet.`
        : `${actor} hasn't received ${whose} ${money(d.amountSen)} for ${bill} yet.`;
    case 'payment_undone':
      return `${actor} undid ${whose} payment of ${money(d.amountSen)} for ${bill}. It's owed again.`;
    case 'reminded':
      return `${actor} reminded ${aboutYou ? 'you' : subject} about ${money(d.amountSen)} for ${bill}.`;
    case 'auto_reminder':
      return `Kabooom emailed you a reminder: you owe ${money(d.amountSen)}.`;
    case 'event_reminder':
      return `${event} is tomorrow: ${d.when}.`;
    case 'photos_linked':
      return `${actor} added a link to the photos of ${event}.`;
    case 'update_posted':
      // The quote closes the line when it already ends a sentence (or was cut short), so there is no full stop after the quote mark.
      return d.note ? `${actor} posted an update on ${event}: “${d.note}”${/[.!?…]$/.test(d.note) ? '' : '.'}` : `${actor} posted an update on ${event}.`;
  }
}

/**
 * Where a line leads: its bill, its event once the bill is gone, or nowhere. An event the viewer has left (`unreachable`)
 * is nowhere: its pages are no longer theirs to open, though what happened in it stays in their log.
 */
export function activityHref(row: ActivityRow, unreachable?: ReadonlySet<string>): string | null {
  if (row.eventId && unreachable?.has(row.eventId)) return null;
  if (row.eventId && row.billId) return `/events/${row.eventId}/bills/${row.billId}`;
  if (row.eventId) return `/events/${row.eventId}`;
  return null;
}

/** A change of answer, as opposed to the first one (which is joining). */
const isChange = (row: ActivityRow) => row.kind === 'answered' && row.details.previous !== undefined && row.details.previous !== 'invited';

/**
 * Lines as the log shows them, newest first, with each run of one person's changes of answer to one event folded into
 * its newest line (review U6: three changes were three lines). `earlier` is how many it covers. Only lines that sit
 * next to each other fold, so nothing is hidden from between two other things that happened.
 */
export function foldAnswerChanges(rows: readonly ActivityRow[]): { row: ActivityRow; earlier: number }[] {
  const shown: { row: ActivityRow; earlier: number }[] = [];
  for (const row of rows) {
    const last = shown.at(-1);
    const sameRun = last && isChange(last.row) && isChange(row) && last.row.eventId === row.eventId && last.row.actorUserId === row.actorUserId;
    if (sameRun) last.earlier += 1;
    else shown.push({ row, earlier: 0 });
  }
  return shown;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The heading a line sits under: "Today", "Yesterday" or the date, by the Malaysian day. */
export function dayLabel(at: Date, now: Date): string {
  const day = startOfMalaysiaDay(at).getTime();
  const today = startOfMalaysiaDay(now).getTime();
  if (day === today) return 'Today';
  if (day === today - DAY_MS) return 'Yesterday';
  return formatEventWhen({ startsAt: at, endsAt: null, allDay: true }, now);
}

/** A line's time of day: "3:05 PM". */
export function timeLabel(at: Date): string {
  return formatTime(at);
}

/** The icon before a to-do line: money you owe points out, a friend's payment or meal for you to look over is a ringed tick, a meal to enter a pencil, a bill to close a tick, a date vote a calendar. */
export function todoIcon(kind: Exclude<TodoItem['kind'], 'invitation'>): IconName {
  switch (kind) {
    case 'owe': return 'arrow-up-right';
    case 'confirm':
    case 'approve': return 'check-circle';
    case 'enter_meal': return 'pencil';
    case 'close': return 'check';
    case 'vote': return 'calendar';
  }
}

/** What a to-do says (spec §6.5). Invitations show the event's own box instead. */
export function todoText(item: TodoItem): string {
  switch (item.kind) {
    case 'invitation':
      return `You're invited to ${item.event.title}`;
    case 'owe':
      return `You owe ${item.payerName} ${money(item.amountSen)} for ${item.billDescription} (${item.eventTitle})`;
    case 'confirm':
      return `${item.name} marked ${money(item.amountSen)} for ${item.billDescription} as paid to you`;
    case 'approve':
      // Someone not on Kabooom enters nothing: the payer or organiser typed their meal, so it wasn't "entered" by them (review F3).
      return item.personKey.startsWith('guest:')
        ? `${item.name} (not on Kabooom) was added to ${item.billDescription} with ${formatMinor(item.mealSen, item.currency)}, ready for you to approve`
        : `${item.name} entered ${formatMinor(item.mealSen, item.currency)} on ${item.billDescription}`;
    case 'enter_meal':
      return `Enter your meal on ${item.billDescription}`;
    case 'close':
      return `${item.billDescription} is ready to close`;
    case 'vote':
      return `Tick the dates you can make for ${item.eventTitle}`;
  }
}
