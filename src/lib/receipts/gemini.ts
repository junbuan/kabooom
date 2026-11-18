import { setTimeout as pause } from 'node:timers/promises';
import { MAX_TOTAL_SEN, parseAmount } from '../money';
import type { ReceiptReader, ReceiptReading } from './reader';

/**
 * Reading receipts with Google Gemini (spec §8.2), in at most 20 seconds; any failure means "type it". When
 * Google says the model is busy, it asks once more after a pause, then the lighter model; nothing else is retried.
 */

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash';
/** Asked when Google says the main model is busy. */
export const FALLBACK_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const READ_TIMEOUT_MS = 20_000;
/** How long to wait before asking a busy model again. */
export const BUSY_PAUSE_MS = 1_000;
const MERCHANT_MAX = 80;

export type GenerateFn = (request: {
  model: string;
  contents: unknown;
  config: { responseMimeType: string; responseJsonSchema: unknown; abortSignal: AbortSignal };
}) => Promise<{ text: string | undefined }>;

const INSTRUCTION = 'Read this receipt. Return the final amount payable (after service charge, SST and any rounding adjustment) as "total", '
  + 'exactly as printed, the currency as "currency" (MYR or RM for Malaysian ringgit), and the shop\'s name as "merchant".';

const ANSWER_SCHEMA = {
  type: 'object',
  properties: { total: { type: 'string' }, currency: { type: 'string' }, merchant: { type: 'string' } },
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
 * Turns Gemini's JSON answer into a reading, or null. The total must be a ringgit amount from RM 0.01 to
 * RM 99,999.99 written with a dot; any other currency counts as unreadable, so the person types it.
 */
export function parseGeminiAnswer(text: string | undefined): ReceiptReading | null {
  if (!text) return null;
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof answer !== 'object' || answer === null || Array.isArray(answer)) return null;
  const { total, currency, merchant } = answer as Record<string, unknown>;
  if (typeof total !== 'string') return null;
  const totalSen = parseAmount(total);
  if (totalSen === null || totalSen < 1 || totalSen > MAX_TOTAL_SEN) return null;
  if (currency !== undefined && currency !== null) {
    if (typeof currency !== 'string') return null;
    const code = currency.trim().toUpperCase();
    if (code !== '' && code !== 'MYR' && code !== 'RM') return null;
  }
  const name = typeof merchant === 'string' ? cut(merchant.trim(), MERCHANT_MAX).trim() : '';
  return { totalSen, merchant: name === '' ? null : name };
}

export function createGeminiReader(opts: {
  apiKey: string; model?: string; timeoutMs?: number; busyPauseMs?: number; generate?: GenerateFn;
}): ReceiptReader & { readonly model: string } {
  const model = opts.model || DEFAULT_GEMINI_MODEL;
  const timeoutMs = opts.timeoutMs ?? READ_TIMEOUT_MS;
  const busyPauseMs = opts.busyPauseMs ?? BUSY_PAUSE_MS;
  const generate = opts.generate ?? sdkGenerate(opts.apiKey);
  // While Google says it's busy: the model, the same again after a pause, then the lighter one (unless it already is).
  const tries = model === FALLBACK_GEMINI_MODEL ? [model, model] : [model, model, FALLBACK_GEMINI_MODEL];
  return {
    kind: 'gemini',
    model,
    async read(photo) {
      // One time limit for every try and pause together.
      const abortSignal = AbortSignal.timeout(timeoutMs);
      // The SDK stops on the signal; this also stops waiting if a request ignores it.
      const timedOut = new Promise<never>((_, reject) => abortSignal.addEventListener('abort', () => reject(abortSignal.reason), { once: true }));
      const data = Buffer.from(photo.bytes).toString('base64');
      for (const [i, tryModel] of tries.entries()) {
        try {
          const response = await Promise.race([
            generate({
              model: tryModel,
              contents: [{ role: 'user', parts: [{ inlineData: { mimeType: photo.contentType, data } }, { text: INSTRUCTION }] }],
              config: { responseMimeType: 'application/json', responseJsonSchema: ANSWER_SCHEMA, abortSignal },
            }),
            timedOut,
          ]);
          // An answer that can't be read wouldn't read any better a second time.
          return parseGeminiAnswer(response.text);
        } catch (error) {
          const next = tries[i + 1];
          // Google's daily limit (429), no answer in time, or anything else: the person types the total.
          if (!next || !isBusy(error) || abortSignal.aborted) {
            console.warn('Reading a receipt failed:', reason(error));
            return null;
          }
          console.warn(`Reading a receipt: ${tryModel} is busy, so asking ${next === tryModel ? 'again' : next}.`);
          // The same model gets a moment to recover; a different one is asked at once.
          if (next === tryModel) {
            try {
              await pause(busyPauseMs, undefined, { signal: abortSignal });
            } catch (stopped) {
              console.warn('Reading a receipt failed:', reason(stopped));
              return null;
            }
          }
        }
      }
      return null;
    },
  };
}
