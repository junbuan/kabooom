import { ActionError, defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { displayNameSchema } from '../lib/account';
import { getAuth } from '../lib/auth';
import { getDb } from '../lib/db/client';
import { PHOTO_REFUSED } from '../lib/bills/copy';
import { PAY_DETAILS_MAX, saveProfile } from '../lib/profiles';
import { MAX_PHOTO_BYTES, sniffImageType } from '../lib/receipts/photo';
import { actorOf, runRule } from './errors';

async function fileBytes(file: File | undefined): Promise<Uint8Array | null> {
  return file && file.size > 0 ? new Uint8Array(await file.arrayBuffer()) : null;
}

export const account = {
  /** The welcome page's name, asked for once after signing up by email code. */
  updateName: defineAction({
    accept: 'form',
    input: z.object({ name: displayNameSchema }),
    handler: async ({ name }, context) => {
      if (!context.locals.user) throw new ActionError({ code: 'UNAUTHORIZED' });
      await getAuth().api.updateUser({ body: { name }, headers: context.request.headers });
      return { name };
    },
  }),

  /**
   * Edit profile's one Save (spec §6.3): the name, "How to pay me", the QR code (a new picture, removed, or left
   * as it is) and automatic reminders. Every field is checked before anything is saved, each message beside its
   * field. An unticked box arrives as nothing: reminders off.
   */
  saveProfile: defineAction({
    accept: 'form',
    input: z.object({
      name: displayNameSchema,
      payDetails: z.string().max(10_000).optional(),
      // An empty file input still sends a file, with no bytes: that leaves the QR code as it is.
      payQr: z.instanceof(File).optional(),
      removePayQr: z.boolean().optional(),
      autoReminders: z.boolean().optional(),
    }).superRefine(async (input, ctx) => {
      // Checked here too, so the messages show beside their fields; the rule checks again.
      if ((input.payDetails ?? '').trim().length > PAY_DETAILS_MAX) {
        ctx.addIssue({ code: 'custom', path: ['payDetails'], message: 'Keep it to 200 characters or fewer.' });
      }
      const bytes = await fileBytes(input.payQr);
      if (bytes && (!sniffImageType(bytes) || bytes.length > MAX_PHOTO_BYTES)) {
        ctx.addIssue({ code: 'custom', path: ['payQr'], message: PHOTO_REFUSED });
      }
    }),
    handler: async ({ name, payDetails, payQr, removePayQr, autoReminders }, context) => {
      const actor = actorOf(context);
      const bytes = await fileBytes(payQr);
      await getAuth().api.updateUser({ body: { name }, headers: context.request.headers });
      await runRule(() => saveProfile(getDb(), actor, {
        payDetails: payDetails ?? '',
        qr: bytes ?? (removePayQr ? 'remove' : 'keep'),
        autoReminders: autoReminders ?? false,
      }));
    },
  }),
};
