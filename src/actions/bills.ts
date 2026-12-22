import { defineAction } from 'astro:actions';
import { z } from 'astro/zod';
import { eq } from 'drizzle-orm';
import { getDb } from '../lib/db/client';
import { bills } from '../lib/db/schema';
import { siteUrl } from '../lib/env';
import { getMailer } from '../lib/mail/mailer';
import { RATE_UNAVAILABLE, TOTAL_TOO_LARGE_FOR_RINGGIT, TOTAL_TOO_SMALL_FOR_RINGGIT } from '../lib/messages';
import { getReceiptReader } from '../lib/receipts/reader';
import { getRates, ringgitFor } from '../lib/rates';
import { nudgeMeal, remindEveryone, remindNow } from '../lib/reminders';
import { isSupportedCurrency, RINGGIT } from '../lib/currency';
import { addItems, readItemsFromReceipt, removeItem, setClaims, stopSplittingByItem, updateItem } from '../lib/bills/items';
import { closeBill, confirmPaid, markIPaid, markPaid, notYet, reopenBill, undoPaid } from '../lib/bills/settle';
import { settleAsDebtor, settleAsPayer, type Settled } from '../lib/bills/settle-with';
import {
  addBill, addGuest, approveAll, approveMeal, checkBillFields, clearMeal, deleteBill, enterGuestMeal, enterMeal, enterMealFor, markNotOnBill, putBack, sendBack, updateBill,
} from '../lib/bills/write';
import type { Notice } from '../lib/notify';
import { validation } from '../lib/errors';
import { actorOf, runRule } from './errors';
import { fileBytes, id } from './fields';
import { sendNotices } from './notices';

const personKey = z.string().min(1).max(80);
/** Text typed into a form. An empty box arrives as nothing, and the rule says what's missing. */
const text = (max: number) => z.string().max(max).optional();

const billFields = {
  description: text(500),
  total: text(100),
  splitMode: z.enum(['by_meal', 'equal']).optional(),
  payerParticipantId: id.optional(),
  /** The bill's currency code, and the ringgit amount for one in another currency (empty: today's rate). */
  currency: text(10),
  ringgit: text(100),
  /** The receipt's service charge and tax, in the bill's currency; empty for none. */
  service: text(100),
  tax: text(100),
  // An empty file input still sends a file, with no bytes: that counts as no photo.
  photo: z.instanceof(File).optional(),
};

/**
 * The form's own checks (src/lib/bills/write.ts), so each message shows beside its field. An empty ringgit amount on
 * a new bill in another currency is left to today's rate: when there is none, that is said beside the box.
 */
async function fieldIssues(
  input: { description?: string; total?: string; splitMode?: string; photo?: File; currency?: string; ringgit?: string; service?: string; tax?: string },
  opts: { ringgitRequired: boolean; lookUpRate: boolean },
) {
  const fields = checkBillFields({
    description: input.description ?? '',
    total: input.total ?? '',
    splitMode: input.splitMode ?? 'by_meal',
    photo: await fileBytes(input.photo),
    currency: input.currency,
    ringgit: input.ringgit,
    service: input.service,
    tax: input.tax,
  }, { ringgitRequired: opts.ringgitRequired });
  const currency = input.currency ?? RINGGIT;
  if (opts.lookUpRate && currency !== RINGGIT && isSupportedCurrency(currency) && !fields.total && !fields.ringgit && !input.ringgit?.trim()) {
    const found = await ringgitFor(getRates(), input.total ?? '', currency);
    // No rate is said beside the ringgit box, where the person types the amount. A total the rate turns into nothing, or
    // into too much, is the total's fault, and the person left the ringgit box empty.
    if ('problem' in found) {
      if (found.problem === 'no_rate') fields.ringgit = RATE_UNAVAILABLE;
      else fields.total = found.problem === 'too_small' ? TOTAL_TOO_SMALL_FOR_RINGGIT : TOTAL_TOO_LARGE_FOR_RINGGIT;
    }
  }
  return Object.entries(fields).map(([field, message]) => ({ code: 'custom' as const, path: [field], message }));
}

const addInput = z.object({ eventId: id, ...billFields }).superRefine(async (input, ctx) => {
  for (const issue of await fieldIssues(input, { ringgitRequired: false, lookUpRate: true })) ctx.addIssue(issue);
});

// A bill being edited already has its ringgit amount: the form sends it back, and the rule works out what it means.
const editInput = z.object({ billId: id, removePhoto: z.boolean().optional(), ...billFields }).superRefine(async (input, ctx) => {
  for (const issue of await fieldIssues(input, { ringgitRequired: true, lookUpRate: false })) ctx.addIssue(issue);
});

const sen = z.number().int().min(0);
const actInput = z.discriminatedUnion('op', [
  z.object({ op: z.literal(['delete', 'clearMeal', 'close', 'reopen', 'remindAll', 'stopItems', 'readItems']), billId: id }),
  // Splitting by item: lines of items to add, one item changed or removed, and what a person ticked (nothing ticked sends no field).
  z.object({ op: z.literal('addItems'), billId: id, lines: text(6000) }),
  z.object({ op: z.literal('updateItem'), billId: id, itemId: id, name: text(200), price: text(40) }),
  z.object({ op: z.literal('removeItem'), billId: id, itemId: id }),
  z.object({ op: z.literal('setClaims'), billId: id, personKey, itemIds: z.array(z.string().max(64)).max(60).optional() }),
  // "I've paid", with a photo of the transfer slip if there is one (review #21).
  z.object({ op: z.literal('iPaid'), billId: id, slip: z.instanceof(File).optional() }),
  z.object({ op: z.literal('nudgeMeal'), billId: id, participantId: id }),
  // Approve all: each waiting meal as it was shown, as "person key=amount" (the key itself holds no "=").
  z.object({ op: z.literal('approveAll'), billId: id, approvals: z.array(z.string().max(120)).min(1).max(60) }),
  z.object({ op: z.literal('enterMeal'), billId: id, meal: text(100) }),
  z.object({ op: z.literal('enterMealFor'), billId: id, participantId: id, meal: text(100) }),
  z.object({ op: z.literal('enterGuestMeal'), billId: id, personKey, meal: text(100) }),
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
      const photo = await fileBytes(input.photo);
      const currency = input.currency ?? RINGGIT;
      // Typed, or today's rate. (A rate that has just gone leaves it empty, and the rule says so beside the box.)
      const filled = (input.ringgit?.trim() || currency === RINGGIT) ? null : await ringgitFor(getRates(), input.total ?? '', currency);
      const ringgit = input.ringgit?.trim() || (filled && 'ringgit' in filled ? filled.ringgit : '');
      const { id: billId } = await runRule(() => addBill(getDb(), actor, input.eventId, {
        description: input.description ?? '',
        total: input.total ?? '',
        currency,
        ringgit,
        service: input.service ?? '',
        tax: input.tax ?? '',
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
      const photo = await fileBytes(input.photo);
      await runRule(() => updateBill(getDb(), actor, input.billId, {
        description: input.description ?? '',
        total: input.total ?? '',
        currency: input.currency,
        ringgit: input.ringgit ?? '',
        // The form always sends both boxes, and an empty one means none: it takes a service charge or tax off.
        service: input.service ?? '',
        tax: input.tax ?? '',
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
    handler: async (input, context): Promise<{ eventId: string; billId: string; deleted?: true; reminded?: number; already?: number; failed?: number; nudged?: true; itemsRead?: number }> => {
      const actor = actorOf(context);
      const db = getDb();
      const { billId } = input;
      // What the bill's rules say should be emailed, sent once they have finished and saved (review #1).
      const outbox: Notice[] = [];
      const done = await runRule(async () => {
        switch (input.op) {
          case 'delete': {
            const { eventId } = await deleteBill(db, actor, billId);
            return { eventId, billId, deleted: true as const };
          }
          case 'clearMeal': await clearMeal(db, actor, billId); break;
          case 'close': await closeBill(db, actor, billId, outbox); break;
          case 'reopen': await reopenBill(db, actor, billId); break;
          case 'iPaid': await markIPaid(db, actor, billId, outbox, await fileBytes(input.slip)); break;
          case 'addItems': await addItems(db, actor, billId, input.lines ?? ''); break;
          case 'updateItem': await updateItem(db, actor, billId, input.itemId, input.name ?? '', input.price ?? ''); break;
          case 'removeItem': await removeItem(db, actor, billId, input.itemId); break;
          case 'stopItems': await stopSplittingByItem(db, actor, billId); break;
          case 'readItems': {
            const itemsRead = await readItemsFromReceipt({ db, reader: getReceiptReader() }, actor, billId);
            return { eventId: await eventOf(billId), billId, itemsRead };
          }
          case 'setClaims': await setClaims(db, actor, billId, input.personKey, input.itemIds ?? []); break;
          case 'enterMeal': await enterMeal(db, actor, billId, input.meal ?? ''); break;
          case 'enterMealFor': await enterMealFor(db, actor, billId, input.participantId, input.meal ?? ''); break;
          case 'enterGuestMeal': await enterGuestMeal(db, actor, billId, input.personKey, input.meal ?? ''); break;
          case 'addGuest': await addGuest(db, actor, billId, input.name ?? '', input.meal ?? ''); break;
          case 'approve': await approveMeal(db, actor, billId, input.personKey, input.expected); break;
          case 'approveAll': {
            const seen = input.approvals.map(entry => {
              const at = entry.lastIndexOf('=');
              return { personKey: entry.slice(0, at), mealSen: Number(entry.slice(at + 1)) };
            });
            if (seen.some(entry => !entry.personKey || !Number.isInteger(entry.mealSen) || entry.mealSen < 0)) throw validation({ approvals: 'Check the meals again.' });
            await approveAll(db, actor, billId, seen);
            break;
          }
          case 'sendBack': await sendBack(db, actor, billId, input.personKey, input.expected, input.note ?? '', outbox); break;
          case 'notOnBill': await markNotOnBill(db, actor, billId, input.personKey); break;
          case 'putBack': await putBack(db, actor, billId, input.personKey); break;
          case 'gotIt': await confirmPaid(db, actor, billId, input.personKey); break;
          case 'markPaid': await markPaid(db, actor, billId, input.personKey); break;
          case 'notYet': await notYet(db, actor, billId, input.personKey); break;
          case 'undoPaid': await undoPaid(db, actor, billId, input.personKey); break;
          case 'remind': {
            await remindNow({ db, mailer: getMailer(), baseUrl: siteUrl() }, actor, billId, input.personKey);
            return { eventId: await eventOf(billId), billId, reminded: 1, already: 0, failed: 0 };
          }
          case 'remindAll': {
            const outcome = await remindEveryone({ db, mailer: getMailer(), baseUrl: siteUrl() }, actor, billId);
            return { eventId: await eventOf(billId), billId, ...outcome };
          }
          case 'nudgeMeal': {
            await nudgeMeal({ db, mailer: getMailer(), baseUrl: siteUrl() }, actor, billId, input.participantId);
            return { eventId: await eventOf(billId), billId, nudged: true as const };
          }
        }
        return { eventId: await eventOf(billId), billId };
      });
      await sendNotices(outbox);
      return done;
    },
  }),
  /**
   * "Settle with" on the Bills page: one person, every bill between them in this event. `side` is who is tapping: the one who owes
   * ("I've paid") or the payer ("Got it" for what was said paid, or "Mark as paid" for what was not). It answers how many bills and
   * how much, so the page can say so.
   */
  settle: defineAction({
    accept: 'form',
    input: z.object({ eventId: id, side: z.enum(['debtor', 'payer']), with: id, mode: z.enum(['confirm', 'mark']).optional() }),
    handler: async ({ eventId, side, with: other, mode }, context): Promise<Settled & { side: 'debtor' | 'payer'; mode: 'confirm' | 'mark' | null }> => {
      const actor = actorOf(context);
      const outbox: Notice[] = [];
      const result = await runRule(() => side === 'debtor'
        ? settleAsDebtor(getDb(), actor, eventId, other, outbox)
        : settleAsPayer(getDb(), actor, eventId, other, mode ?? 'confirm'));
      await sendNotices(outbox);
      return { ...result, side, mode: side === 'payer' ? mode ?? 'confirm' : null };
    },
  }),
};
