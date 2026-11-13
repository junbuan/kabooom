import { parseAmount } from '../money';
import type { ReceiptReader } from './reader';

/** Reads every photo as the same total at "Test Restaurant". For tests and this computer only, never on Vercel. */
export function createFakeReader(total: string): ReceiptReader {
  const totalSen = parseAmount(total);
  if (totalSen === null || totalSen < 1) throw new Error('RECEIPT_FAKE_TOTAL must be an amount, like 275.50');
  return { kind: 'fake', read: async () => ({ totalSen, merchant: 'Test Restaurant' }) };
}
