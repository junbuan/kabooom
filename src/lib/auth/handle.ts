import type { Db } from '../db/client';
import type { Auth } from './index';
import { releaseCodeSend, reserveCodeSend, sendOutcome, type SendOutcome } from './send-code';

const SEND_CODE_PATH = '/email-otp/send-verification-otp';

const LIMIT_MESSAGE = {
  cooldown: 'Please wait a minute before asking for another code.',
  hourly: 'Too many codes requested. Try again in an hour.',
} as const;

const SEND_FAILED_MESSAGE = "We couldn't send the code. Try again in a moment.";

/** The address a send-code request is for, or null when the body isn't JSON with an email in it. */
async function requestedEmail(request: Request): Promise<string | null> {
  try {
    const body = (await request.clone().json()) as { email?: unknown } | null;
    return typeof body?.email === 'string' ? body.email.trim().toLowerCase() : null;
  } catch {
    return null;
  }
}

/**
 * Every sign-in request goes through here. It is the sign-in library's own handler with two corrections
 * to "send me a code", because the library (a) replaces the stored code before it sends the new one and
 * (b) reports success even when the email could not be sent:
 *
 * 1. The per-address limits are checked, and the send reserved, BEFORE the library runs, so a refused
 *    request never invalidates the code already in the person's inbox, and simultaneous requests for
 *    one address cannot all get through.
 * 2. A failed send, which the library swallows, is read back afterwards and reported as an error.
 */
export async function handleAuthRequest(deps: { auth: Auth; db: Db }, request: Request): Promise<Response> {
  const outcome: SendOutcome = {};
  if (request.method === 'POST' && new URL(request.url).pathname.endsWith(SEND_CODE_PATH)) {
    const email = await requestedEmail(request);
    if (email) {
      const reservation = await reserveCodeSend(deps.db, email);
      if (!reservation.ok) return Response.json({ code: 'CODE_THROTTLED', message: LIMIT_MESSAGE[reservation.reason] }, { status: 429 });
      outcome.reservationId = reservation.id;
    }
  }

  try {
    const response = await sendOutcome.run(outcome, () => deps.auth.handler(request));
    if (outcome.failed) return Response.json({ code: 'CODE_SEND_FAILED', message: SEND_FAILED_MESSAGE }, { status: 503 });
    return response;
  } finally {
    // The library turned the request away before sending (a malformed address, its own network limit):
    // free the reservation so it doesn't count against the person.
    if (outcome.reservationId !== undefined && !outcome.settled) await releaseCodeSend(deps.db, outcome.reservationId);
  }
}
