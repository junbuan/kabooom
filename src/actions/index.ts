import { ActionError, defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { displayNameSchema } from '../lib/account';
import { getAuth } from '../lib/auth';

/**
 * Form actions. Each one is thin: it checks who is asking, calls into src/lib, and returns.
 * A form posts to one with `action={actions.account.updateName}`.
 */
export const server = {
  account: {
    updateName: defineAction({
      accept: 'form',
      input: z.object({ name: displayNameSchema }),
      handler: async ({ name }, context) => {
        if (!context.locals.user) throw new ActionError({ code: 'UNAUTHORIZED' });
        await getAuth().api.updateUser({ body: { name }, headers: context.request.headers });
        return { name };
      },
    }),
  },
};
