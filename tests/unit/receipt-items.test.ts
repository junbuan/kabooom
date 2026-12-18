import { describe, it, expect, vi } from 'vitest';
import { createGeminiReader, FALLBACK_GEMINI_MODEL, parseGeminiItems, type GenerateFn } from '../../src/lib/receipts/gemini';
import { createFakeReader } from '../../src/lib/receipts/fake';
import { selectReceiptReader } from '../../src/lib/receipts/reader';

/** Reading a receipt's items, for a bill split by item (Spec §3.9, §5). */

const photo = { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 250]), contentType: 'image/jpeg' };
const answering = (text: string | undefined) => vi.fn<GenerateFn>(async () => ({ text }));

describe('parseGeminiItems', () => {
  it('reads each line\'s name and price in the receipt\'s currency', () => {
    expect(parseGeminiItems('{"currency":"MYR","items":[{"name":"Tom yum","price":"38.00"},{"name":" Fried  rice ","price":"18.5"}]}')).toEqual({
      currency: 'MYR', items: [{ name: 'Tom yum', amountMinor: 3800 }, { name: 'Fried rice', amountMinor: 1850 }],
    });
  });

  it('reads prices the way models write them: a currency beside the amount, a number, a comma', () => {
    expect(parseGeminiItems('{"items":[{"name":"A","price":"RM 12.50"},{"name":"B","price":"12.50 RM"},{"name":"C","price":12.5},{"name":"D","price":"1,250.00"},{"name":"E","price":"12,50"}]}')).toEqual({
      currency: 'MYR', items: [
        { name: 'A', amountMinor: 1250 }, { name: 'B', amountMinor: 1250 }, { name: 'C', amountMinor: 1250 }, { name: 'D', amountMinor: 125000 }, { name: 'E', amountMinor: 1250 },
      ],
    });
  });

  it('reads another currency in its own smallest unit', () => {
    expect(parseGeminiItems('{"currency":"CHF","items":[{"name":"Fondue","price":"CHF 24.50"}]}')).toEqual({ currency: 'CHF', items: [{ name: 'Fondue', amountMinor: 2450 }] });
    expect(parseGeminiItems('{"currency":"JPY","items":[{"name":"Ramen","price":"1,200"},{"name":"Gyoza","price":1500}]}')).toEqual({
      currency: 'JPY', items: [{ name: 'Ramen', amountMinor: 1200 }, { name: 'Gyoza', amountMinor: 1500 }],
    });
    // A whole-number currency has no fraction: that line is dropped, the rest are kept.
    expect(parseGeminiItems('{"currency":"JPY","items":[{"name":"Ramen","price":"12.5"},{"name":"Gyoza","price":"650"}]}')).toEqual({ currency: 'JPY', items: [{ name: 'Gyoza', amountMinor: 650 }] });
  });

  it('drops a line with no name, no price, nothing to pay or a discount, and keeps the others', () => {
    expect(parseGeminiItems('{"items":[{"name":"","price":"5.00"},{"name":"Soup"},{"name":"Free","price":"0.00"},{"name":"Discount","price":"-5.00"},{"name":"Tea","price":"3.00"},7,null,{"price":"1.00"}]}')).toEqual({
      currency: 'MYR', items: [{ name: 'Tea', amountMinor: 300 }],
    });
  });

  it('is nothing when nothing could be read, or the answer is not a list', () => {
    for (const text of ['{"items":[]}', '{"items":[{"name":"Soup","price":"x"}]}', '{}', '{"items":"Soup 5.00"}', '[]', 'null', 'not json', '', undefined]) {
      expect(parseGeminiItems(text), String(text)).toBeNull();
    }
  });

  it('is nothing for a currency that is not one Kabooom lists, or is not a code', () => {
    expect(parseGeminiItems('{"currency":"VND","items":[{"name":"Pho","price":"50000"}]}')).toBeNull();
    expect(parseGeminiItems('{"currency":"S$","items":[{"name":"Pho","price":"5"}]}')).toBeNull();
    expect(parseGeminiItems('{"currency":7,"items":[{"name":"Pho","price":"5"}]}')).toBeNull();
  });

  it('cuts a long name to 60 characters, and keeps to 60 items', () => {
    expect(parseGeminiItems(JSON.stringify({ items: [{ name: 'x'.repeat(100), price: '5.00' }] }))!.items[0].name).toBe('x'.repeat(60));
    const many = { items: Array.from({ length: 80 }, (_, i) => ({ name: `Item ${i + 1}`, price: '1.00' })) };
    const read = parseGeminiItems(JSON.stringify(many))!;
    expect(read.items).toHaveLength(60);
    expect(read.items.at(-1)!.name).toBe('Item 60');
  });
});

describe('the Gemini reader reading items', () => {
  const items = '{"currency":"MYR","items":[{"name":"Tom yum","price":"38.00"}]}';

  it('sends the photo with the question about items, and the schema for a list', async () => {
    const generate = answering(items);
    expect(await createGeminiReader({ apiKey: 'k', generate }).readItems!(photo)).toEqual({ currency: 'MYR', items: [{ name: 'Tom yum', amountMinor: 3800 }] });
    const request = generate.mock.calls[0][0];
    expect(request.contents).toEqual([expect.objectContaining({
      parts: [{ inlineData: { mimeType: 'image/jpeg', data: Buffer.from(photo.bytes).toString('base64') } }, { text: expect.stringContaining('List every item that was ordered') }],
    })]);
    expect(request.config.responseMimeType).toBe('application/json');
    expect(request.config.responseJsonSchema).toMatchObject({ type: 'object', required: ['items'], properties: { items: { type: 'array' } } });
    // Told to leave out what isn't an item.
    expect(JSON.stringify(request.contents)).toContain('Leave out the subtotal, service charge, SST or tax');
  });

  it('asks the lighter model at once when the main one is busy, as for a total', async () => {
    const busy = Object.assign(new Error('high demand'), { status: 503 });
    const generate = vi.fn<GenerateFn>(async request => {
      if (request.model !== FALLBACK_GEMINI_MODEL) throw busy;
      return { text: items };
    });
    expect(await createGeminiReader({ apiKey: 'k', generate, busyPauseMs: 1 }).readItems!(photo)).toEqual({ currency: 'MYR', items: [{ name: 'Tom yum', amountMinor: 3800 }] });
    expect(generate.mock.calls.map(call => call[0].model)).toEqual(['gemini-3.5-flash', FALLBACK_GEMINI_MODEL]);
  });

  it('reads as nothing on a refusal, no answer in time, or an answer that is no list', async () => {
    const refused = vi.fn<GenerateFn>(async () => { throw Object.assign(new Error('quota'), { status: 429 }); });
    expect(await createGeminiReader({ apiKey: 'k', generate: refused }).readItems!(photo)).toBeNull();
    expect(refused).toHaveBeenCalledTimes(1);
    const silent = vi.fn<GenerateFn>(() => new Promise(() => {}));
    expect(await createGeminiReader({ apiKey: 'k', generate: silent, timeoutMs: 50 }).readItems!(photo)).toBeNull();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(await createGeminiReader({ apiKey: 'k', generate: answering('Sorry, no items.') }).readItems!(photo)).toBeNull();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('but not with items Kabooom can use'), 'Sorry, no items.');
    } finally {
      warn.mockRestore();
    }
  });

  it('still reads the total as before', async () => {
    const generate = answering('{"total":"275.50","currency":"MYR","merchant":"Haidilao SS15"}');
    expect(await createGeminiReader({ apiKey: 'k', generate }).read(photo)).toEqual({ total: 27550, currency: 'MYR', merchant: 'Haidilao SS15' });
  });
});

describe('the fake reader for tests', () => {
  it('reads the same items from every photo, when it is given some', async () => {
    const reader = createFakeReader('275.50', 'MYR', 'Tom yum 38.00;Fried rice RM 18.50; Teh tarik 4');
    expect(await reader.readItems!(photo)).toEqual({ currency: 'MYR', items: [
      { name: 'Tom yum', amountMinor: 3800 }, { name: 'Fried rice', amountMinor: 1850 }, { name: 'Teh tarik', amountMinor: 400 },
    ] });
    expect(await reader.read(photo)).toMatchObject({ total: 27550 });
  });

  it('reads no items when it is given none, and refuses items that are not items', () => {
    expect(createFakeReader('275.50').readItems).toBeUndefined();
    expect(() => createFakeReader('275.50', 'MYR', 'Tom yum')).toThrow('RECEIPT_FAKE_ITEMS must be items with prices');
  });

  it('is chosen from the settings, with its items, and never on Vercel', async () => {
    const reader = selectReceiptReader({ RECEIPT_FAKE_TOTAL: '100.00', RECEIPT_FAKE_ITEMS: 'Soup 9.00' });
    expect(await reader!.readItems!(photo)).toEqual({ currency: 'MYR', items: [{ name: 'Soup', amountMinor: 900 }] });
    expect(() => selectReceiptReader({ RECEIPT_FAKE_TOTAL: '100.00', RECEIPT_FAKE_ITEMS: 'Soup 9.00', VERCEL: '1' })).toThrow('not allowed on Vercel');
  });
});
