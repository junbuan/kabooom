import { and, asc, eq, gt, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Db } from './db/client';
import { emailLog, events, participants, profiles, user } from './db/schema';
import { formatEventWhen, formatYmd, whenFields } from './datetime';
import type { Mailer } from './mail/mailer';
import { noticeEmail } from './mail/templates';
import { addDays } from './plan-again';

/**
 * The one nudge before an answer-by date: when an organiser has said by which day they'd like answers, the daily job (about 9 AM
 * Malaysian time) emails everyone invited who has an account and hasn't answered, the day before that date: once, however often the
 * job runs. People invited by email who have no account yet get nothing from it (their invitation link is in the email they were
 * sent; the organiser's "Nudge everyone" sends a new one). Someone who turned notice emails off is left alone. A cancelled event,
 * or one that has already happened, is skipped.
 */

export interface AnswerByDeps { db: Db; mailer: Mailer; baseUrl: string }

const SEND_TIMEOUT_MS = 6_000;
const AT_ONCE = 4;
const BUDGET_MS = 45_000;

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('The mail server took too long')), ms); });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Returns how many emails went out and how many events they were about. */
export async function sendAnswerByNudges(deps: AnswerByDeps, now = new Date()): Promise<{ emails: number; events: number }> {
  const { db } = deps;
  const tomorrow = addDays(whenFields({ startsAt: now, endsAt: null, allDay: true }).startDate, 1);
  const due = await db.select({
    id: events.id, title: events.title, place: events.location, startsAt: events.startsAt, endsAt: events.endsAt, allDay: events.allDay,
    answerBy: events.answerBy, hostName: user.name,
  }).from(events)
    .innerJoin(user, eq(user.id, events.hostId))
    .where(and(eq(events.answerBy, tomorrow), isNull(events.cancelledAt), gt(events.startsAt, now),
      // A date still being voted on is not a date to answer by.
      sql`not exists (select 1 from event_date_options o where o.event_id = ${events.id})`))
    .orderBy(asc(events.startsAt), asc(events.id));
  if (due.length === 0) return { emails: 0, events: 0 };

  const waiting = await db.select({
    eventId: participants.eventId, participantId: participants.id, name: user.name, email: user.email, off: profiles.noticesOff,
  }).from(participants)
    .innerJoin(user, eq(user.id, participants.userId))
    .leftJoin(profiles, eq(profiles.userId, user.id))
    .where(and(inArray(participants.eventId, due.map(event => event.id)), eq(participants.answer, 'invited'), isNull(participants.leftAt), isNotNull(participants.userId)))
    .orderBy(asc(participants.invitedAt), asc(participants.id));
  const jobs = waiting.filter(person => !person.off).map(person => ({ person, event: due.find(event => event.id === person.eventId)! }));

  const started = Date.now();
  const nudged = new Set<string>();
  let emails = 0;
  let next = 0;
  const worker = async () => {
    for (let job = jobs[next++]; job; job = jobs[next++]) {
      if (Date.now() - started > BUDGET_MS) {
        console.warn('Answer-by nudges: ran out of time, so some were not sent');
        return;
      }
      if (await nudgeOne(deps, job.person, job.event, now)) {
        emails += 1;
        nudged.add(job.event.id);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, jobs.length) }, worker));
  return { emails, events: nudged.size };
}

/** Writes the nudge down, sends it and logs the outcome. False when it was already sent, or couldn't be. Never throws. */
async function nudgeOne(
  deps: AnswerByDeps,
  person: { participantId: string; email: string },
  event: { id: string; title: string; place: string; startsAt: Date; endsAt: Date | null; allDay: boolean; answerBy: string | null; hostName: string },
  now: Date,
): Promise<boolean> {
  const { db, mailer, baseUrl } = deps;
  try {
    // Only one run can write this row; whoever finds it there leaves the person alone.
    const claimed = await db.insert(emailLog)
      .values({ kind: 'answer_by_nudge', toEmail: person.email, participantId: person.participantId, status: 'pending', createdAt: now })
      .onConflictDoNothing({ target: emailLog.participantId, where: sql`${emailLog.kind} = 'answer_by_nudge' and ${emailLog.status} <> 'failed'` })
      .returning({ id: emailLog.id });
    if (claimed.length === 0) return false;
    const logId = claimed[0].id;
    const content = noticeEmail({
      subject: `${event.title}: please answer by tomorrow`,
      headline: `${event.hostName} would like your answer for ${event.title} by tomorrow, ${formatYmd(event.answerBy ?? '', now)}.`,
      lines: [`${formatEventWhen({ startsAt: event.startsAt, endsAt: event.endsAt, allDay: event.allDay }, now)} · ${event.place}`, "Going, Maybe or Can't go takes one tap."],
      link: `${baseUrl}/events/${event.id}`, linkLabel: 'Answer', accountLink: `${baseUrl}/account`,
    });
    try {
      await withTimeout(mailer.send({ to: person.email, ...content }), SEND_TIMEOUT_MS);
    } catch (error) {
      await db.update(emailLog).set({ status: 'failed', error: error instanceof Error ? error.message : String(error) }).where(eq(emailLog.id, logId));
      return false;
    }
    await db.update(emailLog).set({ status: 'sent' }).where(eq(emailLog.id, logId));
    return true;
  } catch (error) {
    console.error('Could not send an answer-by nudge', error);
    return false;
  }
}
