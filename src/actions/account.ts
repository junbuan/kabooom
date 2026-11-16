import { ActionError, defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { displayNameSchema } from '../lib/account';
import { getAuth } from '../lib/auth';
import { getDb } from '../lib/db/client';
import { payDetailsProblem, payQrProblem, saveProfile } from '../lib/profiles';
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
      // The rule's own checks, run here too so each message shows beside its field; the rule checks again.
      const noteProblem = payDetailsProblem(input.payDetails ?? '');
      if (noteProblem) ctx.addIssue({ code: 'custom', path: ['payDetails'], message: noteProblem });
      const bytes = await fileBytes(input.payQr);
      const qrProblem = bytes ? payQrProblem(bytes) : undefined;
      if (qrProblem) ctx.addIssue({ code: 'custom', path: ['payQr'], message: qrProblem });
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
