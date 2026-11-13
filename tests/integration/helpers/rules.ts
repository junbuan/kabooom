import { RuleError } from '../../../src/lib/errors';

/** The refusal a rule throws, so a test can check its kind and message. Fails if the rule goes through. */
export async function refusal(work: Promise<unknown>): Promise<RuleError> {
  try {
    await work;
  } catch (error) {
    if (error instanceof RuleError) return error;
    throw error;
  }
  throw new Error('Expected the rule to refuse');
}
