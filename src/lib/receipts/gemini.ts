import { MAX_TOTAL_SEN, parseAmount } from '../money';
import type { ReceiptReader, ReceiptReading } from './reader';

/** Reading receipts with Google Gemini (spec §8.2). One try, at most 20 seconds; any failure means "type it". */

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash';
export const READ_TIMEOUT_MS = 20_000;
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

export function createGeminiReader(opts: { apiKey: string; model?: string; timeoutMs?: number; generate?: GenerateFn }): ReceiptReader & { readonly model: string } {
  const model = opts.model || DEFAULT_GEMINI_MODEL;
  const timeoutMs = opts.timeoutMs ?? READ_TIMEOUT_MS;
  const generate = opts.generate ?? sdkGenerate(opts.apiKey);
  return {
    kind: 'gemini',
    model,
    async read(photo) {
      const abortSignal = AbortSignal.timeout(timeoutMs);
      // The SDK stops on the signal; this also stops waiting if a request ignores it.
      const timedOut = new Promise<never>((_, reject) => abortSignal.addEventListener('abort', () => reject(abortSignal.reason), { once: true }));
      try {
        const response = await Promise.race([
          generate({
            model,
            contents: [{
              role: 'user',
              parts: [{ inlineData: { mimeType: photo.contentType, data: Buffer.from(photo.bytes).toString('base64') } }, { text: INSTRUCTION }],
            }],
            config: { responseMimeType: 'application/json', responseJsonSchema: ANSWER_SCHEMA, abortSignal },
          }),
          timedOut,
        ]);
        return parseGeminiAnswer(response.text);
      } catch (error) {
        // Google's daily limit (429), no answer in time, or anything else: the person types the total. Never retried.
        console.warn('Reading a receipt failed:', error instanceof Error ? error.message : error);
        return null;
      }
    },
  };
}
