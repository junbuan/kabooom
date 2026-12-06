/** Words more than one screen uses, kept in one place so they never drift apart. */

export const SOMETHING_WRONG = 'Something went wrong. Try again.';
export const PHOTO_REFUSED = "That photo can't be used. Try another.";
/** Shown on a bill in another currency when today's rate could not be looked up (the payer types the ringgit amount). */
export const RATE_UNAVAILABLE = "Couldn't look up today's rate. Type the amount in ringgit.";
export const RINGGIT_REQUIRED = 'Enter the amount in ringgit.';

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
