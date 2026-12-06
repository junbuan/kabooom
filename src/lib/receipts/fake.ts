import { isSupportedCurrency, parseMinor } from '../currency';
import type { ReceiptReader } from './reader';

/**
 * Reads every photo as the same total (in ringgit unless a currency is given) at "Test Restaurant". For tests and this
 * computer only, never on Vercel.
 */
export function createFakeReader(total: string, currency = 'MYR'): ReceiptReader {
  if (!isSupportedCurrency(currency)) throw new Error('RECEIPT_FAKE_CURRENCY must be a currency Kaboom lists, like CHF');
  const minor = parseMinor(total, currency);
  if (minor === null || minor < 1) throw new Error('RECEIPT_FAKE_TOTAL must be an amount, like 275.50');
  return { kind: 'fake', read: async () => ({ total: minor, currency, merchant: 'Test Restaurant' }) };
}
