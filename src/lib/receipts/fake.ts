import { parseItemLines } from '../bills/item-split';
import { isSupportedCurrency, parseMinor } from '../currency';
import type { ReceiptReader } from './reader';

/**
 * Reads every photo as the same total (in ringgit unless a currency is given) at "Test Restaurant". For tests and this
 * computer only, never on Vercel.
 */
export function createFakeReader(total: string, currency = 'MYR', items?: string, service?: string, tax?: string): ReceiptReader {
  if (!isSupportedCurrency(currency)) throw new Error('RECEIPT_FAKE_CURRENCY must be a currency Kabooom lists, like CHF');
  const minor = parseMinor(total, currency);
  if (minor === null || minor < 1) throw new Error('RECEIPT_FAKE_TOTAL must be an amount, like 275.50');
  // Items, if given, are the same for every photo too: "Tom yum 38.00;Fried rice 18.50", in the same currency.
  const listed = items === undefined ? null : parseItemLines(items.split(';').join('\n'), currency);
  if (listed && 'error' in listed) throw new Error(`RECEIPT_FAKE_ITEMS must be items with prices, like "Tom yum 38.00;Rice 5.00": ${listed.error}`);
  // The service charge and tax the receipt lists, if given: the same for every photo, in the same currency.
  const extra = (text: string | undefined, name: string): number | null => {
    if (text === undefined) return null;
    const value = parseMinor(text, currency);
    if (value === null || value < 1) throw new Error(`${name} must be an amount, like 25.00`);
    return value;
  };
  const serviceMinor = extra(service, 'RECEIPT_FAKE_SERVICE');
  const taxMinor = extra(tax, 'RECEIPT_FAKE_TAX');
  if ((serviceMinor ?? 0) + (taxMinor ?? 0) >= minor) throw new Error('RECEIPT_FAKE_SERVICE and RECEIPT_FAKE_TAX must come to less than RECEIPT_FAKE_TOTAL');
  return {
    kind: 'fake',
    read: async () => ({ total: minor, currency, merchant: 'Test Restaurant', ...(serviceMinor ? { service: serviceMinor } : {}), ...(taxMinor ? { tax: taxMinor } : {}) }),
    ...(listed ? { readItems: async () => ({ currency, items: listed.items }) } : {}),
  };
}
