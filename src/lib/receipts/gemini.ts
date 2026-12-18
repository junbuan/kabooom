import { setTimeout as pause } from 'node:timers/promises';
import { currencyOf, isSupportedCurrency, MAX_FOREIGN_MINOR, normalizeCurrency, parseMinor, RINGGIT } from '../currency';
import { MAX_TOTAL_SEN } from '../money';
import { cleanItemName, MAX_ITEM_NAME, MAX_ITEMS } from '../bills/item-split';
import type { ItemsReading, ReceiptReader, ReceiptReading, UnsupportedReading } from './reader';

/**
 * Reading receipts with Google Gemini (spec §8.2), in at most 20 seconds; any failure means "type it". When the
 * model is overloaded (Google says it's busy, or it's too slow to answer), the lighter model is asked at once,
 * then the main one again after a pause. Nothing else is retried.
 */

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash';
/** Asked when the main model is overloaded. */
export const FALLBACK_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const READ_TIMEOUT_MS = 20_000;
/**
 * The first try's share of the time. An overloaded model can take 13 seconds to say it's busy, or never answer;
 * a reading usually takes a few seconds, so past this the lighter model gets the rest of the time instead.
 */
export const FIRST_TRY_MS = 8_000;
/** How long to wait before asking a model that was busy again. */
export const BUSY_PAUSE_MS = 1_000;
const MERCHANT_MAX = 80;

export type GenerateFn = (request: {
  model: string;
  contents: unknown;
  config: { responseMimeType: string; responseJsonSchema: unknown; abortSignal: AbortSignal };
}) => Promise<{ text: string | undefined }>;

const INSTRUCTION = 'Read this receipt. Return the final amount payable (after service charge, SST and any rounding adjustment) as "total", '
  + 'written as digits with a dot before the cents and no currency, like 1234.50; the currency as "currency", its ISO 4217 code, like MYR for '
  + 'Malaysian ringgit, which receipts print as RM, or CHF; and the shop\'s name as "merchant". Also return, written the same way, the service '
  + 'charge as "service_charge" and the tax (SST, GST, VAT or service tax) as "tax", each exactly as the receipt prints it on a line of its own. '
  + 'Leave either empty if the receipt doesn\'t print it as a separate amount; never work one out, and never put one inside the other. '
  + 'If this isn\'t a receipt or the total can\'t be read, leave "total" empty.';

const ANSWER_SCHEMA = {
  type: 'object',
  properties: {
    total: { type: 'string', description: 'The final amount payable, as digits with a dot before the cents and no currency, like 1234.50' },
    currency: { type: 'string', description: 'The ISO 4217 currency code, like MYR or CHF' },
    merchant: { type: 'string', description: "The shop's name" },
    service_charge: { type: 'string', description: 'The service charge printed on its own line, as digits with a dot before the cents and no currency, like 25.00; empty if there is none' },
    tax: { type: 'string', description: 'The tax (SST, GST, VAT or service tax) printed on its own line, as digits with a dot before the cents and no currency, like 15.00; empty if there is none' },
  },
  required: ['total'],
};

const ITEMS_INSTRUCTION = 'Read this receipt. List every item that was ordered, one entry each, with "name" (as printed, kept short) and "price" '
  + '(the amount charged for that line, as digits with a dot before the cents and no currency, like 12.50; for a line with a quantity, the line total). '
  + 'Leave out the subtotal, service charge, SST or tax, any rounding adjustment and the final total. Return the currency as "currency", its ISO 4217 code, '
  + 'like MYR for Malaysian ringgit, which receipts print as RM, or CHF. If this isn\'t a receipt or no items can be read, return an empty list.';

const ITEMS_SCHEMA = {
  type: 'object',
  properties: {
    currency: { type: 'string', description: 'The ISO 4217 currency code, like MYR or CHF' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'The item, as printed, kept short' },
          price: { type: 'string', description: 'The amount charged for the line, as digits with a dot before the cents and no currency, like 12.50' },
        },
        required: ['name', 'price'],
      },
    },
  },
  required: ['items'],
};

/** The SDK, loaded on first use so pages that never read a receipt don't pay for it. */
function sdkGenerate(apiKey: string): GenerateFn {
  let client: Promise<{ models: { generateContent: (request: never) => Promise<{ text: string | undefined }> } }> | undefined;
  return async request => {
    client ??= import('@google/genai').then(({ GoogleGenAI }) => new GoogleGenAI({ apiKey }));
    return (await client).models.generateContent(request as never);
  };
}

/**
 * Google's "this model is experiencing high demand, try again later" (503 UNAVAILABLE): the one failure worth
 * another try. A daily limit (429), a bad request or a refused key would only fail again, or use up the quota.
 */
function isBusy(error: unknown): boolean {
  const status = typeof error === 'object' && error !== null ? (error as { status?: unknown }).status : undefined;
  if (typeof status === 'number') return status === 503;
  return error instanceof Error && /"code":\s*503\b|"status":\s*"UNAVAILABLE"/.test(error.message);
}

const reason = (error: unknown) => (error instanceof Error ? error.message : error);

/** Cuts text to `max` UTF-16 units without leaving half of an emoji behind. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const end = /[\uD800-\uDBFF]/.test(text[max - 1]) ? max - 1 : max;
  return text.slice(0, end);
}

/**
 * Turns Gemini's JSON answer into a reading, or null. A missing currency means ringgit. A currency Kabooom has no rate
 * for is named (without reading the total), and anything that isn't a currency code at all is unreadable. The total is
 * read the way the Total box reads it, in that currency, and must be at least one smallest unit and under the limit.
 */
export function parseGeminiAnswer(text: string | undefined): ReceiptReading | UnsupportedReading | null {
  if (!text) return null;
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof answer !== 'object' || answer === null || Array.isArray(answer)) return null;
  const { total, currency, merchant, service_charge, tax } = answer as Record<string, unknown>;
  let code = RINGGIT;
  if (currency !== undefined && currency !== null) {
    if (typeof currency !== 'string') return null;
    if (currency.trim() !== '') {
      const named = normalizeCurrency(currency);
      if (named === null) return null;
      code = named;
    }
  }
  // A photo that isn't a receipt has no total, whatever currency the model guessed: that is unreadable, not "can't convert".
  const hasTotal = (typeof total === 'string' && total.trim() !== '') || (typeof total === 'number' && Number.isFinite(total));
  if (!isSupportedCurrency(code)) return hasTotal ? { unsupportedCurrency: code } : null;
  // Asked for "1234.50"; a model may still give a number, or put the currency beside the amount.
  const minor = amountOf(total, code);
  if (minor === null || minor < 1 || minor > (code === RINGGIT ? MAX_TOTAL_SEN : MAX_FOREIGN_MINOR)) return null;
  const name = typeof merchant === 'string' ? cut(merchant.trim(), MERCHANT_MAX).trim() : '';
  // The service charge and tax are only believed when they are amounts, and fit inside the total with some food left over:
  // a mistake there is dropped, never a reason to refuse the whole receipt.
  const serviceRead = amountOf(service_charge, code);
  const taxRead = amountOf(tax, code);
  const service = serviceRead !== null && serviceRead >= 1 ? serviceRead : null;
  const taxAmount = taxRead !== null && taxRead >= 1 ? taxRead : null;
  const fits = (service ?? 0) + (taxAmount ?? 0) < minor;
  return {
    total: minor, currency: code, merchant: name === '' ? null : name,
    ...(fits && service ? { service } : {}),
    ...(fits && taxAmount ? { tax: taxAmount } : {}),
  };
}

/**
 * An amount as a model wrote it, in `code`'s smallest unit, or null when it isn't one. Asked for "1234.50", a model may still give a
 * number, or put the currency beside the amount. A currency with no cents is sometimes written with a zero fraction ("1500.00"),
 * which is the same amount: one or two zeros only, since three ("1.000") are a thousands separator, and any other fraction is not a
 * whole amount.
 */
function amountOf(value: unknown, code: string): number | null {
  const decimals = currencyOf(code)!.decimals;
  const written = typeof value === 'number' && Number.isFinite(value) ? (decimals === 0 ? String(value) : value.toFixed(2)) : value;
  if (typeof written !== 'string') return null;
  const beside = new RegExp(`^(?:rm|myr|${code})\\s*|\\s*(?:rm|myr|${code})$`, 'gi');
  const bare = written.trim().replace(beside, '');
  return parseMinor(decimals === 0 ? bare.replace(/[.,]0{1,2}$/, '') : bare, code);
}

/**
 * Turns Gemini's answer about a receipt's items into a list, or null. A currency Kabooom has no rate for, or that isn't a currency
 * code, can't be used for a bill; a missing one means ringgit. A line is kept when it has a name and a price of at least one
 * smallest unit, read as the Total box reads it, and dropped otherwise (a discount, a line with no price); the first
 * `MAX_ITEMS` are kept. Nothing readable is null. The payer checks what comes out against the photo, so it is never trusted.
 */
export function parseGeminiItems(text: string | undefined): ItemsReading | null {
  if (!text) return null;
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof answer !== 'object' || answer === null || Array.isArray(answer)) return null;
  const { currency, items } = answer as Record<string, unknown>;
  if (!Array.isArray(items)) return null;
  let code = RINGGIT;
  if (currency !== undefined && currency !== null) {
    if (typeof currency !== 'string') return null;
    if (currency.trim() !== '') {
      const named = normalizeCurrency(currency);
      if (named === null || !isSupportedCurrency(named)) return null;
      code = named;
    }
  }
  const decimals = currencyOf(code)!.decimals;
  const beside = new RegExp(`^(?:rm|myr|${code})\\s*|\\s*(?:rm|myr|${code})$`, 'gi');
  const kept: ItemsReading['items'] = [];
  for (const entry of items) {
    if (kept.length >= MAX_ITEMS) break;
    if (typeof entry !== 'object' || entry === null) continue;
    const { name, price } = entry as Record<string, unknown>;
    if (typeof name !== 'string') continue;
    const written = typeof price === 'number' && Number.isFinite(price) ? (decimals === 0 ? String(price) : price.toFixed(2)) : price;
    if (typeof written !== 'string') continue;
    const bare = written.trim().replace(beside, '');
    const minor = parseMinor(decimals === 0 ? bare.replace(/[.,]0{1,2}$/, '') : bare, code);
    const label = cleanItemName(cut(cleanItemName(name), MAX_ITEM_NAME));
    if (label === '' || minor === null || minor < 1 || minor > (code === RINGGIT ? MAX_TOTAL_SEN : MAX_FOREIGN_MINOR)) continue;
    kept.push({ name: label, amountMinor: minor });
  }
  return kept.length === 0 ? null : { currency: code, items: kept };
}

export function createGeminiReader(opts: {
  apiKey: string; model?: string; timeoutMs?: number; firstTryMs?: number; busyPauseMs?: number; generate?: GenerateFn;
}): ReceiptReader & { readonly model: string } {
  const model = opts.model || DEFAULT_GEMINI_MODEL;
  const timeoutMs = opts.timeoutMs ?? READ_TIMEOUT_MS;
  const firstTryMs = opts.firstTryMs ?? FIRST_TRY_MS;
  const busyPauseMs = opts.busyPauseMs ?? BUSY_PAUSE_MS;
  const generate = opts.generate ?? sdkGenerate(opts.apiKey);
  // While the model is overloaded: the lighter one at once, then the model again (twice, if it is the lighter one).
  const tries = model === FALLBACK_GEMINI_MODEL ? [model, model] : [model, FALLBACK_GEMINI_MODEL, model];
  /** Asks the model one thing about a receipt photo, with the time limit and the fallback for a busy model; null when it can't be had. */
  async function ask<T>(
    photo: { bytes: Uint8Array; contentType: string },
    question: { instruction: string; schema: unknown; parse: (text: string | undefined) => T | null; wanted: string },
  ): Promise<T | null> {
    // One time limit for every try and pause together.
    const overall = AbortSignal.timeout(timeoutMs);
    const data = Buffer.from(photo.bytes).toString('base64');
    for (const [i, tryModel] of tries.entries()) {
      // Each try stops at the overall limit, and the first also at its own share of it, so a model too slow to
      // answer leaves time for the next. The SDK stops on the signal; racing it also stops waiting on a request
      // that ignores it.
      const thisTry = new AbortController();
      const stopTry = () => thisTry.abort(overall.reason);
      overall.addEventListener('abort', stopTry, { once: true });
      const share = i === 0 ? setTimeout(() => thisTry.abort(new Error(`${tryModel} gave no answer in ${firstTryMs} ms`)), firstTryMs) : undefined;
      const stopped = new Promise<never>((_, reject) => thisTry.signal.addEventListener('abort', () => reject(thisTry.signal.reason), { once: true }));
      try {
        if (overall.aborted) throw overall.reason;
        const response = await Promise.race([
          generate({
            model: tryModel,
            contents: [{ role: 'user', parts: [{ inlineData: { mimeType: photo.contentType, data } }, { text: question.instruction }] }],
            config: { responseMimeType: 'application/json', responseJsonSchema: question.schema, abortSignal: thisTry.signal },
          }),
          stopped,
        ]);
        // An answer that can't be used wouldn't read any better a second time. What it said is logged, to find out why.
        const reading = question.parse(response.text);
        if (!reading) console.warn(`Reading a receipt: ${tryModel} answered, but not with ${question.wanted} Kabooom can use:`, cut(response.text ?? '(nothing)', 300));
        return reading;
      } catch (error) {
        const slow = thisTry.signal.aborted && !overall.aborted;
        const next = tries[i + 1];
        // Google's daily limit (429), no answer in time, or anything else: the person types the total.
        if (!next || overall.aborted || !(slow || isBusy(error))) {
          console.warn('Reading a receipt failed:', reason(error));
          return null;
        }
        console.warn(`Reading a receipt: ${tryModel} is ${slow ? 'too slow' : 'busy'}, so asking ${next}.`);
        // A model already asked gets a moment to recover; a different one is asked at once.
        if (tries.slice(0, i + 1).includes(next)) {
          try {
            await pause(busyPauseMs, undefined, { signal: overall });
          } catch (stoppedWaiting) {
            console.warn('Reading a receipt failed:', reason(stoppedWaiting));
            return null;
          }
        }
      } finally {
        clearTimeout(share);
        overall.removeEventListener('abort', stopTry);
      }
    }
    return null;
  }
  return {
    kind: 'gemini',
    model,
    read: photo => ask(photo, { instruction: INSTRUCTION, schema: ANSWER_SCHEMA, parse: parseGeminiAnswer, wanted: 'a total' }),
    readItems: photo => ask(photo, { instruction: ITEMS_INSTRUCTION, schema: ITEMS_SCHEMA, parse: parseGeminiItems, wanted: 'items' }),
  };
}
