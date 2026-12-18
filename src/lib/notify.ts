import { eq, inArray } from 'drizzle-orm';
import type { Db } from './db/client';
import { participants, profiles, user } from './db/schema';
import { recordEmails, type EmailAttempt } from './mail/log';
import type { Mailer } from './mail/mailer';
import { noticeEmail } from './mail/templates';
import { formatAmount } from './money';
import { getPayDetails } from './profiles';

/**
 * Telling people when something changes or waits on them (review #1), by email as well as in Activity. A rule that changes
 * something says who should hear, as plain data (a `Notice`), after its change is saved; `deliverNotices` writes and sends
 * the emails. It never throws: a change is made whether or not the email about it goes.
 *
 * Who is left out: the person who made the change, and anyone who turned these emails off on their Account page. Only what
 * changes someone's plans or money is emailed (see `Notice`); answers, each meal and edits to the plan are not. A member who
 * has muted the event is also left out of the news about it (`QUIET_NOTICES`), but never of money, a cancellation or a new organiser.
 */

export interface NoticeDeps { db: Db; mailer: Mailer; baseUrl: string }

interface Base {
  eventId: string;
  actorUserId: string;
  actorName: string;
  eventTitle: string;
  /** Accounts to tell. The actor, repeats and anyone who opted out are dropped when sending. */
  to: string[];
}

export type Notice =
  | (Base & { kind: 'date_picked'; when: string })
  | (Base & { kind: 'event_changed'; changes: { field: string; from?: string; to?: string }[] })
  /** What the organiser wrote under "Post an update", as they wrote it. */
  | (Base & { kind: 'update_posted'; body: string })
  | (Base & { kind: 'event_cancelled' })
  | (Base & { kind: 'organiser_changed' })
  /** `to` is the people who owe; `amounts` says how much each owes, in sen. */
  | (Base & {
    kind: 'bill_closed'; billId: string; billDescription: string; payerName: string; payerUserId: string | null; amounts: Record<string, number>;
    /** How each one's share comes about from the receipt's service charge and tax ("meal RM 40.00 + service charge RM 4.00 + tax RM 2.64"), when it is known. */
    breakdowns?: Record<string, string>;
  })
  | (Base & { kind: 'said_paid'; billId: string; billDescription: string; amountSen: number })
  /** "Settle with" in one go: what someone says they paid on several bills, and the total. */
  | (Base & { kind: 'said_paid_many'; amountSen: number; bills: { description: string; amountSen: number }[] })
  | (Base & { kind: 'meal_sent_back'; billId: string; billDescription: string; note: string | null });

/** The notices a muted event stops sending. Everything else (money, a cancellation, a new organiser) is sent whatever is muted. */
export const QUIET_NOTICES: ReadonlySet<Notice['kind']> = new Set<Notice['kind']>(['date_picked', 'event_changed', 'update_posted']);

/** The id of the event page's Mute form, which the emails that muting stops link to. */
export const MUTE_FORM_ID = 'mute';

/** The event page at its Mute button. Opening it mutes nothing: the person presses the button there. */
export function muteLink(baseUrl: string, eventId: string): string {
  return `${baseUrl}/events/${eventId}#${MUTE_FORM_ID}`;
}

export interface NoticeMessage { subject: string; headline: string; lines: string[]; link: string; linkLabel: string }

/** What an event change is called in the email. */
const CHANGED: Record<string, string> = { title: 'Name', when: 'Date', place: 'Place' };

/**
 * What one notice says to one recipient. `payDetails` is the payer's "How to pay me", for a closed bill; '' when they have none.
 * Copy never assumes anyone's pronouns.
 */
export function noticeMessage(notice: Notice, recipientUserId: string, baseUrl: string, payDetails = ''): NoticeMessage {
  const event = `${baseUrl}/events/${notice.eventId}`;
  const who = notice.actorName;
  switch (notice.kind) {
    case 'date_picked':
      return { subject: `${notice.eventTitle}: the date is ${notice.when}`, headline: `${who} picked the date for ${notice.eventTitle}.`, lines: [`It's ${notice.when}.`], link: event, linkLabel: 'View event' };
    case 'event_changed': {
      const lines = notice.changes.flatMap(change => {
        if (change.field === 'plan') return ['The plan was updated too.'];
        return CHANGED[change.field] ? [`${CHANGED[change.field]}: ${change.from} → ${change.to}`] : [];
      });
      return { subject: `${notice.eventTitle} changed`, headline: `${who} changed ${notice.eventTitle}.`, lines, link: event, linkLabel: 'View event' };
    }
    case 'update_posted':
      return {
        subject: `${notice.eventTitle}: an update from ${who}`, headline: `${who} posted an update on ${notice.eventTitle}.`,
        lines: notice.body.split('\n').filter(line => line.trim() !== ''), link: event, linkLabel: 'View event',
      };
    case 'event_cancelled':
      return {
        subject: `${notice.eventTitle} was cancelled`, headline: `${who} cancelled ${notice.eventTitle}.`,
        lines: ['If it has bills, you can still settle them in Kabooom.'], link: event, linkLabel: 'View event',
      };
    case 'organiser_changed':
      return {
        subject: `You're now organising ${notice.eventTitle}`, headline: `${who} made you the organiser of ${notice.eventTitle}.`,
        lines: ['You can now edit it, invite people and run its bills.'], link: event, linkLabel: 'View event',
      };
    case 'bill_closed': {
      const owed = formatAmount(notice.amounts[recipientUserId] ?? 0);
      const lines = [`You owe ${notice.payerName} ${owed}.`];
      const made = notice.breakdowns?.[recipientUserId];
      if (made) lines.push(`That is ${made}.`);
      if (payDetails) lines.push(`How to pay ${notice.payerName}: ${payDetails}`);
      return {
        subject: `${notice.billDescription}: you owe ${owed}`, headline: `${who} closed ${notice.billDescription} (${notice.eventTitle}).`,
        lines, link: `${event}/bills/${notice.billId}`, linkLabel: 'View bill',
      };
    }
    case 'said_paid': {
      const amount = formatAmount(notice.amountSen);
      return {
        subject: `${who} says they've paid ${amount}`, headline: `${who} says they've paid ${amount} for ${notice.billDescription}.`,
        lines: ['Confirm it once it has arrived.'], link: `${event}/bills/${notice.billId}`, linkLabel: 'Confirm payment',
      };
    }
    case 'said_paid_many': {
      const total = formatAmount(notice.amountSen);
      return {
        subject: `${who} says they've paid ${total}`, headline: `${who} says they've paid ${total} across ${notice.bills.length} bills in ${notice.eventTitle}.`,
        lines: [...notice.bills.map(bill => `${bill.description}: ${formatAmount(bill.amountSen)}`), 'Confirm them once the money has arrived.'],
        link: `${event}/bills`, linkLabel: 'Confirm payments',
      };
    }
    case 'meal_sent_back':
      return {
        subject: `${who} sent your meal back`, headline: `${who} sent your meal on ${notice.billDescription} back.`,
        lines: notice.note ? [`“${notice.note}”`, 'Change it and save it again.'] : ['Change it and save it again.'],
        link: `${event}/bills/${notice.billId}`, linkLabel: 'Check your meal',
      };
  }
}

/** Some at a time, each with its own time limit and the whole round with a budget, so an action never waits on a slow mail server. */
const AT_ONCE = 6;
const SEND_TIMEOUT_MS = 6_000;
const BUDGET_MS = 9_000;

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('The mail server took too long')), ms); });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

interface Job { to: string; userId: string; participantId: string | null; sentBy: string; message: NoticeMessage; muteLink?: string }

async function sendAll(deps: NoticeDeps, notices: readonly Notice[]): Promise<void> {
  const wanted = notices
    .map(notice => ({ notice, to: [...new Set(notice.to)].filter(id => id !== notice.actorUserId) }))
    .filter(item => item.to.length > 0);
  if (wanted.length === 0) return;

  // Who they are and who has said no, and each one's place in the event for the log: three reads for everyone.
  const userIds = [...new Set(wanted.flatMap(item => item.to))];
  const eventIds = [...new Set(wanted.map(item => item.notice.eventId))];
  const [accounts, places] = await Promise.all([
    deps.db.select({ id: user.id, email: user.email, off: profiles.noticesOff }).from(user)
      .leftJoin(profiles, eq(profiles.userId, user.id)).where(inArray(user.id, userIds)),
    deps.db.select({
      id: participants.id, eventId: participants.eventId, userId: participants.userId, mutedAt: participants.mutedAt, answer: participants.answer, leftAt: participants.leftAt,
    }).from(participants)
      .where(inArray(participants.eventId, eventIds)),
  ]);
  const accountOf = new Map(accounts.map(account => [account.id, account]));
  const placeOf = new Map(places.filter(place => place.userId).map(place => [`${place.eventId}:${place.userId}`, place.id]));
  const mutedIn = new Set(places.filter(place => place.userId && place.mutedAt).map(place => `${place.eventId}:${place.userId}`));
  // Who could mute: a member (answered, still in it). Someone only invited hears the news but has no Mute button to press.
  const memberIn = new Set(places.filter(place => place.userId && place.answer !== 'invited' && !place.leftAt).map(place => `${place.eventId}:${place.userId}`));
  const payDetails = new Map<string, string>();

  const jobs: Job[] = [];
  for (const { notice, to } of wanted) {
    if (notice.kind === 'bill_closed' && notice.payerUserId && !payDetails.has(notice.payerUserId)) {
      payDetails.set(notice.payerUserId, await getPayDetails(deps.db, notice.payerUserId));
    }
    for (const userId of to) {
      const account = accountOf.get(userId);
      if (!account || account.off) continue;
      const place = `${notice.eventId}:${userId}`;
      if (QUIET_NOTICES.has(notice.kind) && mutedIn.has(place)) continue;
      const details = notice.kind === 'bill_closed' && notice.payerUserId ? payDetails.get(notice.payerUserId) ?? '' : '';
      jobs.push({
        to: account.email, userId, participantId: placeOf.get(place) ?? null, sentBy: notice.actorUserId,
        message: noticeMessage(notice, userId, deps.baseUrl, details),
        // News that muting would stop says how to mute just this event (money, a cancellation and a new organiser can't be muted).
        muteLink: QUIET_NOTICES.has(notice.kind) && memberIn.has(place) ? muteLink(deps.baseUrl, notice.eventId) : undefined,
      });
    }
  }

  const attempts: EmailAttempt[] = [];
  const started = Date.now();
  let next = 0;
  const worker = async () => {
    for (let job = jobs[next++]; job; job = jobs[next++]) {
      const base = { kind: 'notice' as const, toEmail: job.to, sentBy: job.sentBy, participantId: job.participantId };
      if (Date.now() - started > BUDGET_MS) {
        attempts.push({ ...base, status: 'failed', error: 'Not sent: ran out of time' });
        continue;
      }
      const { message } = job;
      const content = noticeEmail({ ...message, accountLink: `${deps.baseUrl}/account`, muteLink: job.muteLink });
      try {
        await withTimeout(deps.mailer.send({ to: job.to, ...content }), SEND_TIMEOUT_MS);
        attempts.push({ ...base, status: 'sent' });
      } catch (error) {
        attempts.push({ ...base, status: 'failed', error: error instanceof Error ? error.message : String(error) });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, jobs.length) }, worker));
  await recordEmails(deps.db, attempts);
}

/** Sends the emails for a round of notices, after the change they are about has been saved. Never throws. */
export async function deliverNotices(deps: NoticeDeps, notices: readonly Notice[]): Promise<void> {
  try {
    await sendAll(deps, notices);
  } catch (error) {
    // An email that can't be sent or written down never undoes the change it was about.
    console.error('Could not send notices', error);
  }
}
