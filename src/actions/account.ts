import { ActionError, defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { displayNameSchema } from '../lib/account';
import { getAuth } from '../lib/auth';
import { getDb } from '../lib/db/client';
import { PHOTO_REFUSED } from '../lib/bills/copy';
import { setAutoReminders, setPayDetails, setPayQr } from '../lib/profiles';
import { MAX_PHOTO_BYTES, sniffImageType } from '../lib/receipts/photo';
import { actorOf, runRule } from './errors';

async function fileBytes(file: File | undefined): Promise<Uint8Array | null> {
  return file && file.size > 0 ? new Uint8Array(await file.arrayBuffer()) : null;
}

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

  /** "How to pay me": the note (an empty box clears it), and a QR code picture to add, replace or remove. */
  setPayDetails: defineAction({
    accept: 'form',
    input: z.object({
      payDetails: z.string().max(2000).optional(),
      // An empty file input still sends a file, with no bytes: that leaves the QR code as it is.
      payQr: z.instanceof(File).optional(),
      removePayQr: z.boolean().optional(),
    }).superRefine(async (input, ctx) => {
      // Checked here too, so the message shows beside the QR field; the rule checks again.
      const bytes = await fileBytes(input.payQr);
      if (bytes && (!sniffImageType(bytes) || bytes.length > MAX_PHOTO_BYTES)) {
        ctx.addIssue({ code: 'custom', path: ['payQr'], message: PHOTO_REFUSED });
      }
    }),
    handler: async ({ payDetails, payQr, removePayQr }, context) => {
      const actor = actorOf(context);
      const bytes = await fileBytes(payQr);
      await runRule(async () => {
        await setPayDetails(getDb(), actor, payDetails ?? '');
        if (bytes) await setPayQr(getDb(), actor, bytes);
        else if (removePayQr) await setPayQr(getDb(), actor, null);
      });
    },
  }),

  /** The daily emails about money the actor owes (spec §6.4). An unticked box arrives as nothing: off. */
  setReminders: defineAction({
    accept: 'form',
    input: z.object({ autoReminders: z.boolean().optional() }),
    handler: async ({ autoReminders }, context) => {
      const actor = actorOf(context);
      await runRule(() => setAutoReminders(getDb(), actor, autoReminders ?? false));
    },
  }),
};
