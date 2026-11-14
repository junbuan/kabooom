import { describe, it, expect, vi } from 'vitest';
import { createGeminiReader, DEFAULT_GEMINI_MODEL, parseGeminiAnswer, type GenerateFn } from '../../src/lib/receipts/gemini';
import { createFakeReader } from '../../src/lib/receipts/fake';
import { selectReceiptReader } from '../../src/lib/receipts/reader';

const photo = { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 250]), contentType: 'image/jpeg' };
const INSTRUCTION = 'Read this receipt. Return the final amount payable (after service charge, SST and any rounding adjustment) as "total", '
  + 'exactly as printed, the currency as "currency" (MYR or RM for Malaysian ringgit), and the shop\'s name as "merchant".';
const answering = (text: string | undefined) => vi.fn<GenerateFn>(async () => ({ text }));

describe('parseGeminiAnswer', () => {
  it.each([
    ['{"total":"275.50","currency":"MYR","merchant":"Haidilao SS15"}', { totalSen: 27550, merchant: 'Haidilao SS15' }],
    ['{"total":"RM 1,234.50","currency":"RM"}', { totalSen: 123450, merchant: null }],
    ['{"total":"275.50","merchant":"   "}', { totalSen: 27550, merchant: null }],
    ['{"total":"275.50","currency":"myr","merchant":" Kedai Kopi "}', { totalSen: 27550, merchant: 'Kedai Kopi' }],
    ['{"total":"48.00","currency":"SGD"}', null],
    ['{"total":"0"}', null], ['{"total":"12,50"}', { totalSen: 1250, merchant: null }], ['{"total":"100000.00"}', null], ['{"total":"-5.00"}', null],
    ['{}', null], ['[]', null], ['null', null], ['not json', null], ['', null], [undefined, null],
  ])('parseGeminiAnswer(%j)', (text, reading) => expect(parseGeminiAnswer(text as string | undefined)).toEqual(reading));

  it('cuts a long shop name to 80 characters', () => {
    expect(parseGeminiAnswer(JSON.stringify({ total: '10.00', merchant: 'x'.repeat(120) }))?.merchant).toBe('x'.repeat(80));
    // Never half of an emoji.
    expect(parseGeminiAnswer(JSON.stringify({ total: '10.00', merchant: `${'a'.repeat(79)}😀bbb` }))?.merchant).toBe('a'.repeat(79));
  });
});

describe('the Gemini reader', () => {
  it('sends the photo and asks for JSON', async () => {
    const generate = answering('{"total":"275.50","currency":"MYR","merchant":"Haidilao SS15"}');
    expect(await createGeminiReader({ apiKey: 'test-key', generate }).read(photo)).toEqual({ totalSen: 27550, merchant: 'Haidilao SS15' });
    expect(generate).toHaveBeenCalledTimes(1);
    const request = generate.mock.calls[0][0];
    expect(request.model).toBe('gemini-3.5-flash');
    expect(request.contents).toEqual([{
      role: 'user',
      parts: [{ inlineData: { mimeType: 'image/jpeg', data: Buffer.from(photo.bytes).toString('base64') } }, { text: INSTRUCTION }],
    }]);
    expect(request.config.responseMimeType).toBe('application/json');
    expect(request.config.responseJsonSchema).toEqual({
      type: 'object',
      properties: { total: { type: 'string' }, currency: { type: 'string' }, merchant: { type: 'string' } },
      required: ['total'],
    });
    expect(request.config.abortSignal).toBeInstanceOf(AbortSignal);
  });

  it('uses GEMINI_MODEL when set', async () => {
    const generate = answering('{"total":"1.00"}');
    await createGeminiReader({ apiKey: 'k', model: 'gemini-3.5-flash-lite', generate }).read(photo);
    expect(generate.mock.calls[0][0].model).toBe('gemini-3.5-flash-lite');
    expect(selectReceiptReader({ GEMINI_API_KEY: 'k', GEMINI_MODEL: 'gemini-3.5-flash-lite' })).toMatchObject({ kind: 'gemini', model: 'gemini-3.5-flash-lite' });
    expect(selectReceiptReader({ GEMINI_API_KEY: 'k', GEMINI_MODEL: '' })).toMatchObject({ kind: 'gemini', model: DEFAULT_GEMINI_MODEL });
  });

  it('a refusal from Google, or no answer in time, reads as nothing', async () => {
    const refused = vi.fn<GenerateFn>(async () => { throw Object.assign(new Error('quota'), { status: 429 }); });
    expect(await createGeminiReader({ apiKey: 'k', generate: refused }).read(photo)).toBeNull();
    expect(refused).toHaveBeenCalledTimes(1);

    const silent = vi.fn<GenerateFn>(() => new Promise(() => {}));
    const started = Date.now();
    expect(await createGeminiReader({ apiKey: 'k', generate: silent, timeoutMs: 50 }).read(photo)).toBeNull();
    expect(Date.now() - started).toBeLessThan(2000);
    expect(silent.mock.calls[0][0].config.abortSignal.aborted).toBe(true);

    expect(await createGeminiReader({ apiKey: 'k', generate: answering('Sorry, I cannot read this.') }).read(photo)).toBeNull();
    expect(await createGeminiReader({ apiKey: 'k', generate: answering(undefined) }).read(photo)).toBeNull();
  });
});

describe('choosing the reader', () => {
  it('chooses the reader from settings', async () => {
    expect(selectReceiptReader({ GEMINI_API_KEY: 'k', RECEIPT_FAKE_TOTAL: '275.50', VERCEL: '1' })).toMatchObject({ kind: 'gemini', model: DEFAULT_GEMINI_MODEL });
    expect(() => selectReceiptReader({ RECEIPT_FAKE_TOTAL: '275.50', VERCEL: '1' })).toThrow('RECEIPT_FAKE_TOTAL is not allowed on Vercel');
    const fake = selectReceiptReader({ RECEIPT_FAKE_TOTAL: '275.50' });
    expect(fake?.kind).toBe('fake');
    expect(await fake!.read(photo)).toEqual({ totalSen: 27550, merchant: 'Test Restaurant' });
    expect(selectReceiptReader({})).toBeNull();
    expect(selectReceiptReader({ GEMINI_API_KEY: '', RECEIPT_FAKE_TOTAL: '' })).toBeNull();
  });

  it('a fake total that is not an amount is a setup mistake', () => {
    expect(() => createFakeReader('lots')).toThrow('RECEIPT_FAKE_TOTAL must be an amount, like 275.50');
  });
});
