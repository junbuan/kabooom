import type { APIRoute } from 'astro';
import { createHash, timingSafeEqual } from 'node:crypto';
import { getDb, withRetry } from '../../../lib/db/client';
import { env, siteUrl } from '../../../lib/env';
import { sendAnswerByNudges } from '../../../lib/answer-by';
import { sendEventReminders } from '../../../lib/event-reminders';
import { getMailer } from '../../../lib/mail/mailer';
import { removeDeclinedAfterDate } from '../../../lib/membership';
import { sendDueReminders } from '../../../lib/reminders';

/**
 * The daily job, called by Vercel's cron job at 01:00 UTC, 9 AM in Malaysia: the payment reminders (spec §6.4), the email the day
 * before an event, the one nudge before an answer-by date, and taking people who said Can't go off events whose day has come. Vercel sends `Authorization: Bearer <CRON_SECRET>`; that
 * secret is the only guard, since the job has no session.
 */

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/** Compares in constant time. Hashing both sides first gives them the same length, as the comparison needs. */
function sameSecret(given: string, expected: string): boolean {
  return timingSafeEqual(createHash('sha256').update(given).digest(), createHash('sha256').update(expected).digest());
}

export const GET: APIRoute = async ({ request }) => {
  const secret = env('CRON_SECRET');
  // With no secret set, nothing gets in.
  if (!secret || !sameSecret(request.headers.get('authorization') ?? '', `Bearer ${secret}`)) return json({ error: 'unauthorized' }, 401);
  // At 9 AM after a quiet night the free database may still be asleep: one retry while it wakes, as for pages.
  // Trying again is safe: shares already claimed are never claimed twice, people already reminded of an event are left, and people
  // already taken off are skipped. They don't depend on each other, so one failing never stops the others; the run still
  // fails, to be seen and retried. It can only fail with one of them, so each is written down first.
  const noted = (what: string) => (error: unknown) => {
    console.error(`The daily job could not ${what}:`, error);
    throw error;
  };
  const [reminders, tomorrow, removals, answerBy] = await Promise.allSettled([
    withRetry(() => sendDueReminders({ db: getDb(), mailer: getMailer(), baseUrl: siteUrl() })).catch(noted('send the payment reminders')),
    withRetry(() => sendEventReminders({ db: getDb(), mailer: getMailer(), baseUrl: siteUrl() })).catch(noted("send the reminders of tomorrow's events")),
    withRetry(() => removeDeclinedAfterDate(getDb())).catch(noted("take off the people who can't go")),
    withRetry(() => sendAnswerByNudges({ db: getDb(), mailer: getMailer(), baseUrl: siteUrl() })).catch(noted('nudge the people who have not answered')),
  ]);
  if (reminders.status === 'rejected') throw reminders.reason;
  if (tomorrow.status === 'rejected') throw tomorrow.reason;
  if (removals.status === 'rejected') throw removals.reason;
  if (answerBy.status === 'rejected') throw answerBy.reason;
  return json({
    ...reminders.value, removed: removals.value.removed, eventEmails: tomorrow.value.emails, eventsReminded: tomorrow.value.events,
    answerByEmails: answerBy.value.emails,
  });
};
