import { defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { eq } from 'drizzle-orm';
import { getDb } from '../lib/db/client';
import { bills } from '../lib/db/schema';
import { requireEnv } from '../lib/env';
import { getMailer } from '../lib/mail/mailer';
import { remindNow } from '../lib/reminders';
import { closeBill, confirmPaid, markIPaid, markPaid, notYet, reopenBill, undoPaid } from '../lib/bills/settle';
import {
  addBill, addGuest, approveMeal, checkBillFields, clearMeal, deleteBill, enterMeal, enterMealFor, markNotOnBill, putBack, sendBack, updateBill,
} from '../lib/bills/write';
import { actorOf, runRule } from './errors';

/** An id from a hidden field. Real ids are 12 characters; anything odd is simply not found. */
const id = z.string().min(1).max(64);
const personKey = z.string().min(1).max(80);
/** Text typed into a form. An empty box arrives as nothing, and the rule says what's missing. */
const text = (max: number) => z.string().max(max).optional();

const billFields = {
  description: text(500),
  total: text(100),
  splitMode: z.enum(['by_meal', 'equal']).optional(),
  payerParticipantId: id.optional(),
  // An empty file input still sends a file, with no bytes: that counts as no photo.
  photo: z.instanceof(File).optional(),
};

async function photoBytes(photo: File | undefined): Promise<Uint8Array | null> {
  return photo && photo.size > 0 ? new Uint8Array(await photo.arrayBuffer()) : null;
}

/** The form's own checks (src/lib/bills/write.ts), so each message shows beside its field. */
async function fieldIssues(input: { description?: string; total?: string; splitMode?: string; photo?: File }) {
  const fields = checkBillFields({
    description: input.description ?? '',
    total: input.total ?? '',
    splitMode: input.splitMode ?? 'by_meal',
    photo: await photoBytes(input.photo),
  });
  return Object.entries(fields).map(([field, message]) => ({ code: 'custom' as const, path: [field], message }));
}

const addInput = z.object({ eventId: id, ...billFields }).superRefine(async (input, ctx) => {
  for (const issue of await fieldIssues(input)) ctx.addIssue(issue);
});

const editInput = z.object({ billId: id, removePhoto: z.boolean().optional(), ...billFields }).superRefine(async (input, ctx) => {
  for (const issue of await fieldIssues(input)) ctx.addIssue(issue);
});

const sen = z.number().int().min(0);
const actInput = z.discriminatedUnion('op', [
  z.object({ op: z.literal(['delete', 'clearMeal', 'close', 'reopen', 'iPaid']), billId: id }),
  z.object({ op: z.literal('enterMeal'), billId: id, meal: text(100) }),
  z.object({ op: z.literal('enterMealFor'), billId: id, participantId: id, meal: text(100) }),
  z.object({ op: z.literal('addGuest'), billId: id, name: text(200), meal: text(100) }),
  z.object({ op: z.literal('approve'), billId: id, personKey, expected: sen }),
  z.object({ op: z.literal('sendBack'), billId: id, personKey, expected: sen, note: text(500) }),
  z.object({ op: z.literal(['notOnBill', 'putBack', 'gotIt', 'markPaid', 'notYet', 'undoPaid', 'remind']), billId: id, personKey }),
]);

/** The event a bill belongs to. Only asked after a rule has let the actor in. */
async function eventOf(billId: string): Promise<string> {
  const [bill] = await getDb().select({ eventId: bills.eventId }).from(bills).where(eq(bills.id, billId));
  return bill?.eventId ?? '';
}

export const billActions = {
  add: defineAction({
    accept: 'form',
    input: addInput,
    handler: async (input, context) => {
      const actor = actorOf(context);
      const photo = await photoBytes(input.photo);
      const { id: billId } = await runRule(() => addBill(getDb(), actor, input.eventId, {
        description: input.description ?? '',
        total: input.total ?? '',
        splitMode: input.splitMode ?? 'by_meal',
        payerParticipantId: input.payerParticipantId,
        photo,
      }));
      return { eventId: input.eventId, billId };
    },
  }),

  edit: defineAction({
    accept: 'form',
    input: editInput,
    handler: async (input, context) => {
      const actor = actorOf(context);
      const photo = await photoBytes(input.photo);
      await runRule(() => updateBill(getDb(), actor, input.billId, {
        description: input.description ?? '',
        total: input.total ?? '',
        splitMode: input.splitMode ?? 'by_meal',
        ...(input.payerParticipantId ? { payerParticipantId: input.payerParticipantId } : {}),
        photo,
        removePhoto: input.removePhoto ?? false,
      }));
      return { eventId: await eventOf(input.billId), billId: input.billId };
    },
  }),

  /** Everything else done on a bill's page: one form per button, told apart by `op`. */
  act: defineAction({
    accept: 'form',
    input: actInput,
    handler: async (input, context): Promise<{ eventId: string; billId: string; deleted?: true; reminded?: true }> => {
      const actor = actorOf(context);
      const db = getDb();
      const { billId } = input;
      return runRule(async () => {
        switch (input.op) {
          case 'delete': {
            const { eventId } = await deleteBill(db, actor, billId);
            return { eventId, billId, deleted: true as const };
          }
          case 'clearMeal': await clearMeal(db, actor, billId); break;
          case 'close': await closeBill(db, actor, billId); break;
          case 'reopen': await reopenBill(db, actor, billId); break;
          case 'iPaid': await markIPaid(db, actor, billId); break;
          case 'enterMeal': await enterMeal(db, actor, billId, input.meal ?? ''); break;
          case 'enterMealFor': await enterMealFor(db, actor, billId, input.participantId, input.meal ?? ''); break;
          case 'addGuest': await addGuest(db, actor, billId, input.name ?? '', input.meal ?? ''); break;
          case 'approve': await approveMeal(db, actor, billId, input.personKey, input.expected); break;
          case 'sendBack': await sendBack(db, actor, billId, input.personKey, input.expected, input.note ?? ''); break;
          case 'notOnBill': await markNotOnBill(db, actor, billId, input.personKey); break;
          case 'putBack': await putBack(db, actor, billId, input.personKey); break;
          case 'gotIt': await confirmPaid(db, actor, billId, input.personKey); break;
          case 'markPaid': await markPaid(db, actor, billId, input.personKey); break;
          case 'notYet': await notYet(db, actor, billId, input.personKey); break;
          case 'undoPaid': await undoPaid(db, actor, billId, input.personKey); break;
          case 'remind': {
            await remindNow({ db, mailer: getMailer(), baseUrl: requireEnv('BETTER_AUTH_URL') }, actor, billId, input.personKey);
            return { eventId: await eventOf(billId), billId, reminded: true as const };
          }
        }
        return { eventId: await eventOf(billId), billId };
      });
    },
  }),
};
