import { z } from 'zod';

/** Control characters (line breaks and tabs are two) and the marks that turn text round. A name goes into email subjects and sits among other people's words. */
const STRAY_MARKS = /[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]+/gu;

/** The name friends see: 1 to 50 characters, at least one of which can be seen. Stray marks and runs of spaces become one space. */
export const displayNameSchema = z.string()
  .overwrite(name => name.replace(STRAY_MARKS, ' ').replace(/\s+/g, ' ').trim())
  .min(1, 'Enter a name.')
  .max(50, 'Keep it to 50 characters or fewer.')
  .regex(/[\p{L}\p{N}\p{P}\p{S}]/u, 'Enter a name.');

/** The name a new account starts with: what sign-in gave, if it keeps to the rule; otherwise none, and /welcome asks for one. */
export function startingName(given: unknown): string {
  const name = displayNameSchema.safeParse(given);
  return name.success ? name.data : '';
}
