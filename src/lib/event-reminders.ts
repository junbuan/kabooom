import { asc, eq, gte, inArray, isNull, lt, sql, and } from 'drizzle-orm';
import { recordActivity } from './activity';
import type { Db } from './db/client';
import { emailLog, events, participants, profiles, user } from './db/schema';
import { formatEventWhen, formatTime, startOfMalaysiaDay } from './datetime';
import type { Mailer } from './mail/mailer';
import { eventReminderEmail } from './mail/templates';
import { muteLink } from './notify';
import { googleMapsLink } from './places';

/**
 * The email the day before an event: the daily job (at about 9 AM Malaysian time) emails everyone going, or maybe going, to an
 * event that starts tomorrow, with when, where, the plan, a map link and who is going. Someone who turned it off on their Account
 * page, or who muted the event, is left out (they still count among who is going). An event whose date is still being voted on, or that was cancelled, is skipped.
 *
 * Each person is reminded once per event: their reminder is written down, in a row only one run can write, before the email goes, so
 * a job delivered twice, or two runs at once, never sends one twice. An email that fails is marked failed, and doesn't count, so a
 * later run the same day may try again.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** How many names of who is going an email lists; the rest are counted. */
export const GOING_LISTED = 10;
const AT_ONCE = 4;
const SEND_TIMEOUT_MS = 8_000;
/** The whole round's time: past it, nobody else is emailed (it would run into the function's own limit). */
const BUDGET_MS = 45_000;

export interface EventReminderDeps { db: Db; mailer: Mailer; baseUrl: string }

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('The mail server took too long')), ms); });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Returns how many emails went out and how many events they were for. */
export async function sendEventReminders(deps: EventReminderDeps, now = new Date()): Promise<{ emails: number; events: number }> {
  const { db } = deps;
  const tomorrow = new Date(startOfMalaysiaDay(now).getTime() + DAY_MS);
  const dayAfter = new Date(tomorrow.getTime() + DAY_MS);
  const due = await db.select({
    id: events.id, title: events.title, description: events.description, place: events.location,
    startsAt: events.startsAt, endsAt: events.endsAt, allDay: events.allDay,
  }).from(events).where(and(
    gte(events.startsAt, tomorrow), lt(events.startsAt, dayAfter), isNull(events.cancelledAt),
    // A date still being voted on isn't tomorrow yet, whatever the page says.
    sql`not exists (select 1 from event_date_options o where o.event_id = ${events.id})`,
  )).orderBy(asc(events.startsAt), asc(events.id));
  if (due.length === 0) return { emails: 0, events: 0 };

  const members = await db.select({
    eventId: participants.eventId, participantId: participants.id, userId: participants.userId, answer: participants.answer, role: participants.role,
    name: user.name, email: user.email, off: profiles.eventRemindersOff, mutedAt: participants.mutedAt,
  }).from(participants)
    .innerJoin(user, eq(user.id, participants.userId))
    .leftJoin(profiles, eq(profiles.userId, user.id))
    .where(and(inArray(participants.eventId, due.map(event => event.id)), inArray(participants.answer, ['going', 'maybe']), isNull(participants.leftAt)))
    .orderBy(asc(participants.invitedAt), asc(participants.id));

  const jobs: { event: (typeof due)[number]; member: (typeof members)[number]; going: string[]; goingMore: number }[] = [];
  for (const event of due) {
    const here = members.filter(member => member.eventId === event.id);
    // Who is going: the organiser first, then in the order people were invited.
    const going = [...here.filter(m => m.answer === 'going' && m.role === 'host'), ...here.filter(m => m.answer === 'going' && m.role !== 'host')].map(m => m.name);
    for (const member of here) {
      // Someone who muted the event is still on its list of who is going; they just aren't emailed.
      if (member.off || member.mutedAt || member.userId === null) continue;
      jobs.push({ event, member, going: going.slice(0, GOING_LISTED), goingMore: Math.max(0, going.length - GOING_LISTED) });
    }
  }

  const started = Date.now();
  const remindedEvents = new Set<string>();
  let emails = 0;
  let next = 0;
  const worker = async () => {
    for (let job = jobs[next++]; job; job = jobs[next++]) {
      if (Date.now() - started > BUDGET_MS) {
        console.warn('Event reminders: ran out of time, so some were not sent');
        return;
      }
      if (await remindOne(deps, job, now)) {
        emails += 1;
        remindedEvents.add(job.event.id);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, jobs.length) }, worker));
  return { emails, events: remindedEvents.size };
}

/** Writes the reminder down, sends it and logs the outcome. False when it was already sent, or couldn't be. Never throws. */
async function remindOne(
  deps: EventReminderDeps,
  job: { event: { id: string; title: string; description: string; place: string; startsAt: Date; endsAt: Date | null; allDay: boolean };
    member: { participantId: string; userId: string | null; answer: string; email: string }; going: string[]; goingMore: number },
  now: Date,
): Promise<boolean> {
  const { db, mailer, baseUrl } = deps;
  const { event, member } = job;
  try {
    // Only one run can write this row; whoever finds it there leaves the person alone.
    const claimed = await db.insert(emailLog)
      .values({ kind: 'event_reminder', toEmail: member.email, participantId: member.participantId, status: 'pending', createdAt: now })
      .onConflictDoNothing({ target: emailLog.participantId, where: sql`${emailLog.kind} = 'event_reminder' and ${emailLog.status} <> 'failed'` })
      .returning({ id: emailLog.id });
    if (claimed.length === 0) return false;
    const logId = claimed[0].id;
    const when = formatEventWhen({ startsAt: event.startsAt, endsAt: event.endsAt, allDay: event.allDay }, now);
    const content = eventReminderEmail({
      title: event.title,
      when,
      place: event.place,
      mapLink: googleMapsLink(event.place),
      plan: event.description,
      going: job.going,
      goingMore: job.goingMore,
      answer: member.answer === 'maybe' ? 'maybe' : 'going',
      link: `${baseUrl}/events/${event.id}`,
      accountLink: `${baseUrl}/account`,
      // Muting stops this email, and only members going or maybe going get it, so each can mute it.
      muteLink: muteLink(baseUrl, event.id),
    });
    // The time of day goes in the subject: "Tomorrow: Steamboat Night, 7:00 PM".
    const subject = event.allDay ? content.subject : `${content.subject}, ${formatTime(event.startsAt)}`;
    try {
      await withTimeout(mailer.send({ to: member.email, ...content, subject }), SEND_TIMEOUT_MS);
    } catch (error) {
      await db.update(emailLog).set({ status: 'failed', error: error instanceof Error ? error.message : String(error) }).where(eq(emailLog.id, logId));
      return false;
    }
    await db.update(emailLog).set({ status: 'sent' }).where(eq(emailLog.id, logId));
    // Only once the email has gone, so Notifications never claim a reminder that didn't arrive.
    if (member.userId) {
      await recordActivity(db, { kind: 'event_reminder', eventId: event.id, actorUserId: null, details: { eventTitle: event.title, when }, to: [member.userId] }, now);
    }
    return true;
  } catch (error) {
    console.error('Could not send an event reminder', error);
    return false;
  }
}
