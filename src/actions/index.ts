import { account } from './account';
import { billActions } from './bills';
import { events } from './events';

/**
 * Form actions. Each one is thin: it checks who is asking, calls a rule in src/lib, and returns.
 * A form posts to one with `action={actions.events.create}`.
 */
export const server = { account, events, bills: billActions };
