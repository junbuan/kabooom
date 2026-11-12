import { AsyncLocalStorage } from 'node:async_hooks';
import type { Db } from '../db/client';
import { countSentEmails, recordEmail } from '../mail/log';
import type { Mailer } from '../mail/mailer';
import { signInCodeEmail } from '../mail/templates';

/** One code per address per minute, five per hour. */
export const CODE_COOLDOWN_SECONDS = 60;
export const CODES_PER_HOUR = 5;

export type CodeLimit = { ok: true } | { ok: false; reason: 'cooldown' | 'hourly' };

/**
 * What happened while one request tried to email a code. The sign-in library swallows a failed send
 * and reports success, so the send records its failure here and handle.ts reads it back.
 */
export const sendOutcome = new AsyncLocalStorage<{ failed?: boolean }>();

/** Whether another sign-in code may be emailed to an address right now. Only delivered codes count. */
export async function checkCodeLimit(db: Db, email: string): Promise<CodeLimit> {
  const toEmail = email.toLowerCase();
  const now = Date.now();
  const lastMinute = await countSentEmails(db, { kind: 'signin_code', toEmail, since: new Date(now - CODE_COOLDOWN_SECONDS * 1000) });
  if (lastMinute >= 1) return { ok: false, reason: 'cooldown' };
  const lastHour = await countSentEmails(db, { kind: 'signin_code', toEmail, since: new Date(now - 60 * 60 * 1000) });
  if (lastHour >= CODES_PER_HOUR) return { ok: false, reason: 'hourly' };
  return { ok: true };
}

/** Emails a sign-in code and logs the attempt. A delivery failure is logged and then passed on. */
export async function sendSignInCode(deps: { db: Db; mailer: Mailer }, input: { email: string; code: string }): Promise<void> {
  const toEmail = input.email.toLowerCase();
  try {
    await deps.mailer.send({ to: toEmail, ...signInCodeEmail({ code: input.code }) });
  } catch (error) {
    await recordEmail(deps.db, { kind: 'signin_code', toEmail, status: 'failed', error: error instanceof Error ? error.message : String(error) });
    throw error;
  }
  await recordEmail(deps.db, { kind: 'signin_code', toEmail, status: 'sent' });
}
