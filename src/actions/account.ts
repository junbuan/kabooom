import { ActionError, defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { displayNameSchema } from '../lib/account';
import { getAuth } from '../lib/auth';
import { getDb } from '../lib/db/client';
import { setPayDetails } from '../lib/profiles';
import { actorOf, runRule } from './errors';

export const account = {
  updateName: defineAction({
    accept: 'form',
    input: z.object({ name: displayNameSchema }),
    handler: async ({ name }, context) => {
      if (!context.locals.user) throw new ActionError({ code: 'UNAUTHORIZED' });
      await getAuth().api.updateUser({ body: { name }, headers: context.request.headers });
      return { name };
    },
  }),

  /** "How to pay me". An empty box clears it. */
  setPayDetails: defineAction({
    accept: 'form',
    input: z.object({ payDetails: z.string().max(2000).optional() }),
    handler: async ({ payDetails }, context) => {
      await runRule(() => setPayDetails(getDb(), actorOf(context), payDetails ?? ''));
    },
  }),
};
