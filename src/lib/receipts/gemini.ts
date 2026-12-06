import { setTimeout as pause } from 'node:timers/promises';
import { currencyOf, isSupportedCurrency, MAX_FOREIGN_MINOR, normalizeCurrency, parseMinor, RINGGIT } from '../currency';
import { MAX_TOTAL_SEN } from '../money';
import type { ReceiptReader, ReceiptReading, UnsupportedReading } from './reader';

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
  + 'Malaysian ringgit, which receipts print as RM, or CHF; and the shop\'s name as "merchant". If this isn\'t a receipt or the total can\'t be read, leave "total" empty.';

const ANSWER_SCHEMA = {
  type: 'object',
  properties: {
    total: { type: 'string', description: 'The final amount payable, as digits with a dot before the cents and no currency, like 1234.50' },
    currency: { type: 'string', description: 'The ISO 4217 currency code, like MYR or CHF' },
    merchant: { type: 'string', description: "The shop's name" },
  },
  required: ['total'],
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
 * Turns Gemini's JSON answer into a reading, or null. A missing currency means ringgit. A currency Kaboom has no rate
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
  const { total, currency, merchant } = answer as Record<string, unknown>;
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
  const decimals = currencyOf(code)!.decimals;
  const written = typeof total === 'number' && Number.isFinite(total) ? (decimals === 0 ? String(total) : total.toFixed(2)) : total;
  if (typeof written !== 'string') return null;
  const beside = new RegExp(`^(?:rm|myr|${code})\\s*|\\s*(?:rm|myr|${code})$`, 'gi');
  // A currency with no cents is sometimes written with a zero fraction ("1500.00"), which is the same amount. One or two
  // zeros only: three ("1.000") are a thousands separator, and any other fraction is not a whole amount.
  const bare = written.trim().replace(beside, '');
  const minor = parseMinor(decimals === 0 ? bare.replace(/[.,]0{1,2}$/, '') : bare, code);
  if (minor === null || minor < 1 || minor > (code === RINGGIT ? MAX_TOTAL_SEN : MAX_FOREIGN_MINOR)) return null;
  const name = typeof merchant === 'string' ? cut(merchant.trim(), MERCHANT_MAX).trim() : '';
  return { total: minor, currency: code, merchant: name === '' ? null : name };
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
  return {
    kind: 'gemini',
    model,
    async read(photo) {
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
              contents: [{ role: 'user', parts: [{ inlineData: { mimeType: photo.contentType, data } }, { text: INSTRUCTION }] }],
              config: { responseMimeType: 'application/json', responseJsonSchema: ANSWER_SCHEMA, abortSignal: thisTry.signal },
            }),
            stopped,
          ]);
          // An answer that can't be used wouldn't read any better a second time. What it said is logged, to find out why.
          const reading = parseGeminiAnswer(response.text);
          if (!reading) console.warn(`Reading a receipt: ${tryModel} answered, but not with a total Kaboom can use:`, cut(response.text ?? '(nothing)', 300));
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
    },
  };
}
