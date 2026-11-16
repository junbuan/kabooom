/**
 * What the sign-in page says when something goes wrong. Kept apart from the page script so the
 * wording can be tested without a browser.
 */

/** A typed or pasted code, tidied: digits only, at most six. "482 913" and "482913\n" both work. */
export function normalizeCode(input: string): string {
  return input.replace(/\D/g, '').slice(0, 6);
}

import { SOMETHING_WRONG } from '../messages';

const SEND_FAILED = "We couldn't send the code. Try again in a moment.";

const BY_CODE: Record<string, string> = {
  CODE_SEND_FAILED: SEND_FAILED,
  INVALID_EMAIL: 'Enter a valid email address.',
  // Asking for a new code replaces the old one, so say which code to use.
  INVALID_OTP: "That code isn't right. Use the newest code we sent and try again.",
  OTP_EXPIRED: 'That code has expired. Ask for a new one.',
  TOO_MANY_ATTEMPTS: 'Too many tries. Ask for a new code.',
};

/**
 * The message for a failed sign-in request. A known error code wins, then "too many requests",
 * then a fallback that depends on whether a code was being sent or checked.
 */
export function authErrorMessage(
  error: { code?: string; status?: number; message?: string } | null | undefined,
  context: 'send' | 'verify',
): string {
  // The server says which limit was hit (a minute's wait, or the hourly cap).
  if (error?.code === 'CODE_THROTTLED') return error.message || 'Please wait a minute before asking for another code.';
  if (error?.code && BY_CODE[error.code]) return BY_CODE[error.code];
  if (error?.status === 429) return 'Too many requests. Try again in a few minutes.';
  return context === 'send' ? SEND_FAILED : SOMETHING_WRONG;
}
