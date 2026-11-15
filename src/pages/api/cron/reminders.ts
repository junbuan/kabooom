import type { APIRoute } from 'astro';
import { createHash, timingSafeEqual } from 'node:crypto';
import { getDb, withRetry } from '../../../lib/db/client';
import { env, requireEnv } from '../../../lib/env';
import { getMailer } from '../../../lib/mail/mailer';
import { sendDueReminders } from '../../../lib/reminders';

/**
 * The daily payment reminders (spec §6.4), called by Vercel's cron job at 01:00 UTC, 9 AM in Malaysia. Vercel
 * sends `Authorization: Bearer <CRON_SECRET>`; that secret is the only guard, since the job has no session.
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
  // Trying again is safe: shares already claimed are never claimed twice.
  const result = await withRetry(() => sendDueReminders({ db: getDb(), mailer: getMailer(), baseUrl: requireEnv('BETTER_AUTH_URL') }));
  return json(result);
};
