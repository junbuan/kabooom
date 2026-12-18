import { plainMinor } from '../currency';
import type { ReceiptReading, UnsupportedReading } from './reader';

/**
 * What the scan route tells the Add a bill form (spec §6.7): the total as the Total box takes it, written in its own
 * currency, or that the receipt is in a currency Kabooom can't convert, or that it couldn't be read. Kept apart from
 * the route so it can be tested, and so the form's script knows its shape.
 */
export type ScanAnswer =
  | { total: string; currency: string; merchant: string | null; service?: string; tax?: string }
  | { unsupportedCurrency: string }
  | { unreadable: true };

export function scanAnswer(reading: ReceiptReading | UnsupportedReading | null): ScanAnswer {
  if (!reading) return { unreadable: true };
  if ('unsupportedCurrency' in reading) return { unsupportedCurrency: reading.unsupportedCurrency };
  return {
    total: plainMinor(reading.total, reading.currency),
    currency: reading.currency,
    merchant: reading.merchant,
    // Only the ones the receipt listed.
    ...(reading.service ? { service: plainMinor(reading.service, reading.currency) } : {}),
    ...(reading.tax ? { tax: plainMinor(reading.tax, reading.currency) } : {}),
  };
}
