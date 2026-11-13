import { AsyncLocalStorage } from 'node:async_hooks';
import { and, count, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { emailLog } from '../db/schema';
import { recordEmail } from '../mail/log';
import type { Mailer } from '../mail/mailer';
import { signInCodeEmail } from '../mail/templates';

/** One code per address per minute, five per hour. */
export const CODE_COOLDOWN_SECONDS = 60;
export const CODES_PER_HOUR = 5;

export type CodeReservation = { ok: true; id: number } | { ok: false; reason: 'cooldown' | 'hourly' };

/**
 * What happened while one request tried to email a code. The sign-in library swallows a failed send
 * and reports success, so the send records its outcome here and handle.ts reads it back.
 */
export interface SendOutcome {
  /** The email_log row reserved for this request's code. */
  reservationId?: number;
  /** The library got as far as sending (whether or not it worked). */
  settled?: boolean;
  failed?: boolean;
}

export const sendOutcome = new AsyncLocalStorage<SendOutcome>();

/**
 * Checks the per-address limits and, if a code may be sent, reserves the send with a "pending" row in
 * the email log, all while holding a lock on the address. A second request for the same address waits
 * for the lock and then sees the reservation, so simultaneous requests cannot all get through.
 * The lock lasts only for this short transaction: the email itself is sent outside it.
 */
export async function reserveCodeSend(db: Db, email: string): Promise<CodeReservation> {
  const toEmail = email.toLowerCase();
  return db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`signin_code:${toEmail}`}))`);
    // Delivered and still-sending codes count; failed ones don't, so a failed send can be retried at once.
    const countSince = async (seconds: number) => {
      const [row] = await tx
        .select({ n: count() })
        .from(emailLog)
        .where(and(
          eq(emailLog.kind, 'signin_code'),
          eq(emailLog.toEmail, toEmail),
          inArray(emailLog.status, ['sent', 'pending']),
          sql`${emailLog.createdAt} > now() - make_interval(secs => ${seconds})`,
        ));
      return row.n;
    };
    if ((await countSince(CODE_COOLDOWN_SECONDS)) >= 1) return { ok: false, reason: 'cooldown' } as const;
    if ((await countSince(60 * 60)) >= CODES_PER_HOUR) return { ok: false, reason: 'hourly' } as const;
    const [row] = await tx.insert(emailLog).values({ kind: 'signin_code', toEmail, status: 'pending' }).returning({ id: emailLog.id });
    return { ok: true, id: row.id } as const;
  });
}

/** Frees a reservation the library never used (it turned the request away before sending). */
export async function releaseCodeSend(db: Db, id: number): Promise<void> {
  await db.delete(emailLog).where(and(eq(emailLog.id, id), eq(emailLog.status, 'pending')));
}

/**
 * Emails a sign-in code and logs the attempt: on the reserved row when there is one, otherwise as a
 * new row. A delivery failure is logged and then passed on.
 */
export async function sendSignInCode(
  deps: { db: Db; mailer: Mailer },
  input: { email: string; code: string; reservationId?: number },
): Promise<void> {
  const toEmail = input.email.toLowerCase();
  const settle = async (status: 'sent' | 'failed', error: string | null) => {
    if (input.reservationId === undefined) await recordEmail(deps.db, { kind: 'signin_code', toEmail, status, error });
    else await deps.db.update(emailLog).set({ status, error }).where(eq(emailLog.id, input.reservationId));
  };
  try {
    await deps.mailer.send({ to: toEmail, ...signInCodeEmail({ code: input.code }) });
  } catch (error) {
    await settle('failed', error instanceof Error ? error.message : String(error));
    throw error;
  }
  await settle('sent', null);
}
