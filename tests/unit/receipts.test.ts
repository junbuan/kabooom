import { describe, it, expect, vi } from 'vitest';
import { createGeminiReader, DEFAULT_GEMINI_MODEL, FALLBACK_GEMINI_MODEL, parseGeminiAnswer, type GenerateFn } from '../../src/lib/receipts/gemini';
import { createFakeReader } from '../../src/lib/receipts/fake';
import { selectReceiptReader } from '../../src/lib/receipts/reader';

const photo = { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 250]), contentType: 'image/jpeg' };
const INSTRUCTION = 'Read this receipt. Return the final amount payable (after service charge, SST and any rounding adjustment) as "total", '
  + 'written as digits with a dot before the cents and no currency, like 1234.50; the currency as "currency", its ISO 4217 code, like MYR for '
  + 'Malaysian ringgit, which receipts print as RM, or CHF; and the shop\'s name as "merchant". Also return, written the same way, the service '
  + 'charge as "service_charge" and the tax (SST, GST, VAT or service tax) as "tax", each exactly as the receipt prints it on a line of its own. '
  + 'Leave either empty if the receipt doesn\'t print it as a separate amount; never work one out, and never put one inside the other. '
  + 'If this isn\'t a receipt or the total can\'t be read, leave "total" empty.';
const answering = (text: string | undefined) => vi.fn<GenerateFn>(async () => ({ text }));

describe('parseGeminiAnswer', () => {
  it.each([
    ['{"total":"275.50","currency":"MYR","merchant":"Haidilao SS15"}', { total: 27550, currency: 'MYR', merchant: 'Haidilao SS15' }],
    ['{"total":"RM 1,234.50","currency":"RM"}', { total: 123450, currency: 'MYR', merchant: null }],
    ['{"total":"275.50","merchant":"   "}', { total: 27550, currency: 'MYR', merchant: null }],
    ['{"total":"275.50","currency":"myr","merchant":" Kedai Kopi "}', { total: 27550, currency: 'MYR', merchant: 'Kedai Kopi' }],
    ['{"total":"48.00","currency":"SGD"}', { total: 4800, currency: 'SGD', merchant: null }],
    // As models write them: a currency next to the amount, a number, or the currency spelled out.
    ['{"total":"MYR 45.60","currency":"MYR"}', { total: 4560, currency: 'MYR', merchant: null }], ['{"total":"45.60 MYR"}', { total: 4560, currency: 'MYR', merchant: null }],
    ['{"total":"45.60RM"}', { total: 4560, currency: 'MYR', merchant: null }], ['{"total":45.6}', { total: 4560, currency: 'MYR', merchant: null }], ['{"total":-5}', null],
    ['{"total":"45.60","currency":"Ringgit Malaysia"}', { total: 4560, currency: 'MYR', merchant: null }],
    ['{"total":"45.60","currency":"MYR (RM)"}', { total: 4560, currency: 'MYR', merchant: null }], ['{"total":"45.60","currency":"S$"}', null],
    ['{"total":"0"}', null], ['{"total":"12,50"}', { total: 1250, currency: 'MYR', merchant: null }], ['{"total":"100000.00"}', null], ['{"total":"-5.00"}', null],
    // Other currencies: read in their own smallest unit, the way the form reads them.
    ['{"total":"54.50","currency":"CHF","merchant":"Berghotel"}', { total: 5450, currency: 'CHF', merchant: 'Berghotel' }],
    ['{"total":"1,000","currency":"JPY"}', { total: 1000, currency: 'JPY', merchant: null }],
    ['{"total":"50.000","currency":"IDR"}', { total: 50000, currency: 'IDR', merchant: null }],
    ['{"total":"CHF 54.50","currency":"CHF"}', { total: 5450, currency: 'CHF', merchant: null }],
    ['{"total":"54.50 CHF","currency":" chf "}', { total: 5450, currency: 'CHF', merchant: null }],
    ['{"total":45.6,"currency":"CHF"}', { total: 4560, currency: 'CHF', merchant: null }],
    ['{"total":1000,"currency":"JPY"}', { total: 1000, currency: 'JPY', merchant: null }],
    ['{"total":"12.5","currency":"JPY"}', null], ['{"total":12.5,"currency":"JPY"}', null],
    // A model told to write "1234.50" may write a whole-number currency with a zero fraction: the same amount. Three zeros
    // ("1.000") are a thousands separator, so they stay a thousand; any other fraction is refused.
    ['{"total":"1500.00","currency":"JPY"}', { total: 1500, currency: 'JPY', merchant: null }],
    ['{"total":"1,500.00","currency":"JPY"}', { total: 1500, currency: 'JPY', merchant: null }],
    ['{"total":"50000.0","currency":"IDR"}', { total: 50000, currency: 'IDR', merchant: null }],
    ['{"total":"1.000","currency":"JPY"}', { total: 1000, currency: 'JPY', merchant: null }],
    ['{"total":"1.000,00","currency":"IDR"}', { total: 1000, currency: 'IDR', merchant: null }],
    ['{"total":"1500.50","currency":"JPY"}', null], ['{"total":"0.00","currency":"JPY"}', null],
    ['{"total":"0","currency":"CHF"}', null], ['{"total":"10000000.00","currency":"CHF"}', null],
    // A currency Kabooom has no rate for is named, so the person is told rather than left guessing.
    ['{"total":"100000","currency":"VND"}', { unsupportedCurrency: 'VND' }],
    ['{"total":"not an amount","currency":"vnd"}', { unsupportedCurrency: 'VND' }],
    // No total at all (a photo that isn't a receipt) is unreadable, whatever currency the model guessed.
    ['{"total":"","currency":"VND"}', null], ['{"currency":"VND"}', null], ['{"total":null,"currency":"VND"}', null], ['{"total":"  ","currency":"VND"}', null],
    ['{"total":250000,"currency":"VND"}', { unsupportedCurrency: 'VND' }],
    ['{"total":"5","currency":"S$"}', null], ['{"total":"5","currency":7}', null],
    ['{}', null], ['[]', null], ['null', null], ['not json', null], ['', null], [undefined, null],
  ])('parseGeminiAnswer(%j)', (text, reading) => expect(parseGeminiAnswer(text as string | undefined)).toEqual(reading));

  it('cuts a long shop name to 80 characters', () => {
    expect(parseGeminiAnswer(JSON.stringify({ total: '10.00', merchant: 'x'.repeat(120) }))).toMatchObject({ merchant: 'x'.repeat(80) });
    // Never half of an emoji.
    expect(parseGeminiAnswer(JSON.stringify({ total: '10.00', merchant: `${'a'.repeat(79)}😀bbb` }))).toMatchObject({ merchant: 'a'.repeat(79) });
  });
});

// The service charge and tax a receipt lists on lines of their own: read the way the total is, and only believed when they fit.
describe('parseGeminiAnswer: service charge and tax', () => {
  it.each([
    ['{"total":"275.50","service_charge":"25.00","tax":"15.00"}', { total: 27550, currency: 'MYR', merchant: null, service: 2500, tax: 1500 }],
    ['{"total":"275.50","service_charge":"25.00","tax":""}', { total: 27550, currency: 'MYR', merchant: null, service: 2500 }],
    ['{"total":"275.50","tax":"RM 15.00"}', { total: 27550, currency: 'MYR', merchant: null, tax: 1500 }],
    ['{"total":"275.50","service_charge":25,"tax":15.5}', { total: 27550, currency: 'MYR', merchant: null, service: 2500, tax: 1550 }],
    // None printed, or not an amount, or nothing: the reading is just as before.
    ['{"total":"275.50","service_charge":"","tax":null}', { total: 27550, currency: 'MYR', merchant: null }],
    ['{"total":"275.50","service_charge":"none","tax":"0.00"}', { total: 27550, currency: 'MYR', merchant: null }],
    // Not believed: together they would be the whole bill or more, so both go and the total is still read.
    ['{"total":"275.50","service_charge":"200.00","tax":"100.00"}', { total: 27550, currency: 'MYR', merchant: null }],
    ['{"total":"275.50","service_charge":"275.50"}', { total: 27550, currency: 'MYR', merchant: null }],
    // In the receipt's own currency.
    ['{"total":"54.50","currency":"CHF","service_charge":"4.50"}', { total: 5450, currency: 'CHF', merchant: null, service: 450 }],
    ['{"total":"1500","currency":"JPY","tax":"136"}', { total: 1500, currency: 'JPY', merchant: null, tax: 136 }],
  ])('%s', (text, reading) => expect(parseGeminiAnswer(text)).toEqual(reading));
});

describe('the Gemini reader', () => {
  it('sends the photo and asks for JSON', async () => {
    const generate = answering('{"total":"275.50","currency":"MYR","merchant":"Haidilao SS15"}');
    expect(await createGeminiReader({ apiKey: 'test-key', generate }).read(photo)).toEqual({ total: 27550, currency: 'MYR', merchant: 'Haidilao SS15' });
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
      properties: {
        total: { type: 'string', description: 'The final amount payable, as digits with a dot before the cents and no currency, like 1234.50' },
        currency: { type: 'string', description: 'The ISO 4217 currency code, like MYR or CHF' },
        merchant: { type: 'string', description: "The shop's name" },
        service_charge: { type: 'string', description: 'The service charge printed on its own line, as digits with a dot before the cents and no currency, like 25.00; empty if there is none' },
        tax: { type: 'string', description: 'The tax (SST, GST, VAT or service tax) printed on its own line, as digits with a dot before the cents and no currency, like 15.00; empty if there is none' },
      },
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

  it("logs what Gemini answered when it can't be used, so the reason can be found", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(await createGeminiReader({ apiKey: 'k', generate: answering('{"total":"about forty"}') }).read(photo)).toBeNull();
      expect(warn).toHaveBeenCalledWith('Reading a receipt: gemini-3.5-flash answered, but not with a total Kabooom can use:', '{"total":"about forty"}');
      expect(await createGeminiReader({ apiKey: 'k', generate: answering(undefined) }).read(photo)).toBeNull();
      expect(warn).toHaveBeenLastCalledWith('Reading a receipt: gemini-3.5-flash answered, but not with a total Kabooom can use:', '(nothing)');
    } finally {
      warn.mockRestore();
    }
  });

  describe('when Google says the model is busy', () => {
    const busy = () => Object.assign(new Error('{"error":{"code":503,"status":"UNAVAILABLE"}}'), { status: 503 });
    /** Busy for the first `times` tries, then answers. */
    const busyThen = (times: number, text = '{"total":"42.00"}') => {
      let calls = 0;
      return vi.fn<GenerateFn>(async () => { if (calls++ < times) throw busy(); return { text }; });
    };
    const models = (generate: ReturnType<typeof busyThen>) => generate.mock.calls.map(call => call[0].model);

    it('asks the lighter model at once', async () => {
      const generate = busyThen(1);
      expect(await createGeminiReader({ apiKey: 'k', generate, busyPauseMs: 1 }).read(photo)).toEqual({ total: 4200, currency: 'MYR', merchant: null });
      expect(models(generate)).toEqual([DEFAULT_GEMINI_MODEL, FALLBACK_GEMINI_MODEL]);
    });

    it('then the main model again after a pause, and then gives up', async () => {
      const generate = busyThen(2);
      expect(await createGeminiReader({ apiKey: 'k', generate, busyPauseMs: 1 }).read(photo)).toEqual({ total: 4200, currency: 'MYR', merchant: null });
      expect(models(generate)).toEqual([DEFAULT_GEMINI_MODEL, FALLBACK_GEMINI_MODEL, DEFAULT_GEMINI_MODEL]);
      const alwaysBusy = busyThen(99);
      expect(await createGeminiReader({ apiKey: 'k', generate: alwaysBusy, busyPauseMs: 1 }).read(photo)).toBeNull();
      expect(alwaysBusy).toHaveBeenCalledTimes(3);
    });

    it('asks the lighter model when the main one is too slow, leaving it the rest of the time', async () => {
      // Seen live: an overloaded model can take 13 seconds to say it's busy, or never answer at all.
      const generate = vi.fn<GenerateFn>(({ model }) =>
        (model === DEFAULT_GEMINI_MODEL ? new Promise(() => {}) : Promise.resolve({ text: '{"total":"42.00"}' })));
      expect(await createGeminiReader({ apiKey: 'k', generate, firstTryMs: 30, timeoutMs: 2000, busyPauseMs: 1 }).read(photo))
        .toEqual({ total: 4200, currency: 'MYR', merchant: null });
      expect(models(generate)).toEqual([DEFAULT_GEMINI_MODEL, FALLBACK_GEMINI_MODEL]);
    });

    it('with GEMINI_MODEL already the lighter model, tries it twice', async () => {
      const alwaysBusy = busyThen(99);
      expect(await createGeminiReader({ apiKey: 'k', model: FALLBACK_GEMINI_MODEL, generate: alwaysBusy, busyPauseMs: 1 }).read(photo)).toBeNull();
      expect(models(alwaysBusy)).toEqual([FALLBACK_GEMINI_MODEL, FALLBACK_GEMINI_MODEL]);
    });

    it('never retries a daily limit, a bad request, or an answer it could not read', async () => {
      for (const status of [429, 400, 403]) {
        const refused = vi.fn<GenerateFn>(async () => { throw Object.assign(new Error('no'), { status }); });
        expect(await createGeminiReader({ apiKey: 'k', generate: refused, busyPauseMs: 1 }).read(photo)).toBeNull();
        expect(refused).toHaveBeenCalledTimes(1);
      }
      const unreadable = answering('{"total":"about forty"}');
      expect(await createGeminiReader({ apiKey: 'k', generate: unreadable, busyPauseMs: 1 }).read(photo)).toBeNull();
      expect(unreadable).toHaveBeenCalledTimes(1);
    });

    it('keeps every try inside the one time limit', async () => {
      const started = Date.now();
      // Busy, the lighter model busy too, then a pause far longer than the limit: the limit wins.
      const generate = busyThen(99);
      expect(await createGeminiReader({ apiKey: 'k', generate, timeoutMs: 50, busyPauseMs: 60_000 }).read(photo)).toBeNull();
      expect(generate).toHaveBeenCalledTimes(2);
      // Busy, then a try that never answers: the limit wins again.
      let calls = 0;
      const hangs = vi.fn<GenerateFn>(() => (calls++ === 0 ? Promise.reject(busy()) : new Promise(() => {})));
      expect(await createGeminiReader({ apiKey: 'k', generate: hangs, timeoutMs: 50, busyPauseMs: 1 }).read(photo)).toBeNull();
      expect(Date.now() - started).toBeLessThan(2000);
    });
  });
});

describe('choosing the reader', () => {
  it('chooses the reader from settings', async () => {
    expect(selectReceiptReader({ GEMINI_API_KEY: 'k', RECEIPT_FAKE_TOTAL: '275.50', VERCEL: '1' })).toMatchObject({ kind: 'gemini', model: DEFAULT_GEMINI_MODEL });
    expect(() => selectReceiptReader({ RECEIPT_FAKE_TOTAL: '275.50', VERCEL: '1' })).toThrow('RECEIPT_FAKE_TOTAL is not allowed on Vercel');
    const fake = selectReceiptReader({ RECEIPT_FAKE_TOTAL: '275.50' });
    expect(fake?.kind).toBe('fake');
    expect(await selectReceiptReader({ RECEIPT_FAKE_TOTAL: '54.50', RECEIPT_FAKE_CURRENCY: 'CHF' })!.read(photo))
      .toEqual({ total: 5450, currency: 'CHF', merchant: 'Test Restaurant' });
    expect(await fake!.read(photo)).toEqual({ total: 27550, currency: 'MYR', merchant: 'Test Restaurant' });
    expect(selectReceiptReader({})).toBeNull();
    expect(selectReceiptReader({ GEMINI_API_KEY: '', RECEIPT_FAKE_TOTAL: '' })).toBeNull();
  });

  it('the fake reader can list a service charge and tax too, in its own currency', async () => {
    const reader = selectReceiptReader({ RECEIPT_FAKE_TOTAL: '275.50', RECEIPT_FAKE_SERVICE: '23.85', RECEIPT_FAKE_TAX: '13.15' })!;
    expect(await reader.read(photo)).toEqual({ total: 27550, currency: 'MYR', merchant: 'Test Restaurant', service: 2385, tax: 1315 });
    expect(await selectReceiptReader({ RECEIPT_FAKE_TOTAL: '54.50', RECEIPT_FAKE_CURRENCY: 'CHF', RECEIPT_FAKE_SERVICE: '4.50' })!.read(photo))
      .toEqual({ total: 5450, currency: 'CHF', merchant: 'Test Restaurant', service: 450 });
  });

  it('a fake service charge or tax that is not an amount, or is too much, is a setup mistake', () => {
    expect(() => createFakeReader('275.50', 'MYR', undefined, 'lots')).toThrow('RECEIPT_FAKE_SERVICE must be an amount, like 25.00');
    expect(() => createFakeReader('275.50', 'MYR', undefined, undefined, '0')).toThrow('RECEIPT_FAKE_TAX must be an amount, like 25.00');
    expect(() => createFakeReader('275.50', 'MYR', undefined, '200.00', '100.00')).toThrow('must come to less than RECEIPT_FAKE_TOTAL');
  });

  it('a fake total that is not an amount is a setup mistake', () => {
    expect(() => createFakeReader('lots')).toThrow('RECEIPT_FAKE_TOTAL must be an amount, like 275.50');
    expect(() => createFakeReader('12.5', 'JPY')).toThrow('RECEIPT_FAKE_TOTAL must be an amount, like 275.50');
    expect(() => createFakeReader('10', 'XYZ')).toThrow('RECEIPT_FAKE_CURRENCY must be a currency Kabooom lists, like CHF');
  });
});
