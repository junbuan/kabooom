import { ActionError, type ActionAPIContext } from 'astro:actions';
import { RuleError, type RuleErrorKind } from '../lib/errors';
import type { SessionUser } from '../lib/session';

/** The signed-in person making the request. Signed out, the action fails as UNAUTHORIZED. */
export function actorOf(context: ActionAPIContext): SessionUser {
  const user = context.locals.user;
  if (!user) throw new ActionError({ code: 'UNAUTHORIZED' });
  return user;
}

const CODES = {
  validation: 'BAD_REQUEST',
  // Not found and not allowed read the same, so an action never confirms that something exists.
  not_found: 'NOT_FOUND',
  forbidden: 'NOT_FOUND',
  limit: 'TOO_MANY_REQUESTS',
  conflict: 'CONFLICT',
} as const satisfies Record<RuleErrorKind, string>;

/** Runs a rule from src/lib, turning its refusal into the matching ActionError. Any other error is a real failure and is rethrown. */
export async function runRule<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof RuleError)) throw error;
    const code = CODES[error.kind];
    throw new ActionError({ code, message: code === 'NOT_FOUND' ? 'Not found' : error.message });
  }
}
