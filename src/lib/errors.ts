/**
 * What a rule (src/lib) throws when it refuses. Actions turn these into responses
 * (src/actions/errors.ts); a `forbidden` is shown as "not found", so it never reveals that a thing exists.
 */
export type RuleErrorKind = 'validation' | 'not_found' | 'forbidden' | 'limit' | 'conflict';

export class RuleError extends Error {
  constructor(
    readonly kind: RuleErrorKind,
    message: string,
    /** For `validation`: a message per field, keyed by the field's name. */
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
    this.name = 'RuleError';
  }
}

/** Input broke a rule. The error's message is the first field's message. */
export function validation(fields: Record<string, string>): RuleError {
  return new RuleError('validation', Object.values(fields)[0] ?? 'Check the form.', fields);
}

/** No such thing, or the actor may not see it. */
export function notFound(): RuleError {
  return new RuleError('not_found', 'Not found');
}

/** The actor may see it but not do this. */
export function forbidden(): RuleError {
  return new RuleError('forbidden', 'Not found');
}

export function limitExceeded(message: string): RuleError {
  return new RuleError('limit', message);
}

/** The state changed underneath, or doesn't allow this right now. */
export function conflict(message: string): RuleError {
  return new RuleError('conflict', message);
}
