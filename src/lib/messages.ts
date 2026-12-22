import { formatAmount, MAX_TOTAL_SEN } from './money';

/** Words more than one screen uses, kept in one place so they never drift apart. */

export const SOMETHING_WRONG = 'Something went wrong. Try again.';
/** Said in the browser when nothing came back at all: no signal, most often. */
export const UNREACHABLE = "Couldn't reach Kabooom. Check your connection and try again.";
/** The same for a form: when the signal goes halfway it may have arrived, so this never says for certain that it didn't. */
export const MAY_NOT_HAVE_GONE = "Couldn't reach Kabooom, so that may not have gone through. Check your connection and try again.";
export const PHOTO_REFUSED = "That photo can't be used. Try another.";
/** Shown on a bill in another currency when today's rate could not be looked up (the payer types the ringgit amount). */
export const RATE_UNAVAILABLE = "Couldn't look up today's rate. Type the amount in ringgit.";
export const RINGGIT_REQUIRED = 'Enter the amount in ringgit.';
/**
 * A total in another currency that comes to less than a sen, or more than a bill can be, in ringgit. Said beside the
 * total, and written to stand alone where the form can only show it at the top.
 */
export const TOTAL_TOO_SMALL_FOR_RINGGIT = 'That total is too small to turn into ringgit. Type the amount in ringgit.';
export const TOTAL_TOO_LARGE_FOR_RINGGIT = `That total is more than ${formatAmount(MAX_TOTAL_SEN)} in ringgit.`;

const SAYABLE = new Set(['BAD_REQUEST', 'CONFLICT', 'TOO_MANY_REQUESTS']);

/**
 * What a failed action says to the person. A rule's own refusals are written for people; anything else (a form's raw
 * input check, something that vanished or isn't theirs, a crash) gets a plain "try again". A body too big to read can
 * only have been a picture.
 */
export function actionErrorMessage(error: { code: string; message: string; type?: string }): string {
  if (error.code === 'CONTENT_TOO_LARGE' || error.code === 'PAYLOAD_TOO_LARGE') return PHOTO_REFUSED;
  if (error.type === 'AstroActionInputError') return SOMETHING_WRONG;
  return SAYABLE.has(error.code) ? error.message : SOMETHING_WRONG;
}
