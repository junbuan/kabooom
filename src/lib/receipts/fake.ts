import { parseItemLines } from '../bills/item-split';
import { isSupportedCurrency, parseMinor } from '../currency';
import type { ReceiptReader } from './reader';

/**
 * Reads every photo as the same total (in ringgit unless a currency is given) at "Test Restaurant". For tests and this
 * computer only, never on Vercel.
 */
export function createFakeReader(total: string, currency = 'MYR', items?: string): ReceiptReader {
  if (!isSupportedCurrency(currency)) throw new Error('RECEIPT_FAKE_CURRENCY must be a currency Kaboom lists, like CHF');
  const minor = parseMinor(total, currency);
  if (minor === null || minor < 1) throw new Error('RECEIPT_FAKE_TOTAL must be an amount, like 275.50');
  // Items, if given, are the same for every photo too: "Tom yum 38.00;Fried rice 18.50", in the same currency.
  const listed = items === undefined ? null : parseItemLines(items.split(';').join('\n'), currency);
  if (listed && 'error' in listed) throw new Error(`RECEIPT_FAKE_ITEMS must be items with prices, like "Tom yum 38.00;Rice 5.00": ${listed.error}`);
  return {
    kind: 'fake',
    read: async () => ({ total: minor, currency, merchant: 'Test Restaurant' }),
    ...(listed ? { readItems: async () => ({ currency, items: listed.items }) } : {}),
  };
}
