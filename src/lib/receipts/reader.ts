import { env } from '../env';
import { createFakeReader } from './fake';
import { createGeminiReader } from './gemini';

/**
 * What a receipt says: the amount payable in the smallest unit of its currency (sen for ringgit, cents for francs, whole
 * yen), which is a currency Kaboom lists, and the shop's name when it could be read.
 */
export interface ReceiptReading {
  total: number;
  currency: string;
  merchant: string | null;
}

/** The items a receipt lists, each in the smallest unit of the receipt's currency, for a bill split by item. */
export interface ItemsReading {
  currency: string;
  items: { name: string; amountMinor: number }[];
}

/** A receipt in a currency Kaboom has no rate for: said so, rather than guessed at. */
export interface UnsupportedReading {
  unsupportedCurrency: string;
}

/** Reads the total off a receipt photo. `null` means it couldn't, for whatever reason: the person types it. */
export interface ReceiptReader {
  readonly kind: 'gemini' | 'fake';
  read(photo: { bytes: Uint8Array; contentType: string }): Promise<ReceiptReading | UnsupportedReading | null>;
  /** Reads the items off a receipt photo, for a bill split by item. `null` means it couldn't: the payer types them. */
  readItems?(photo: { bytes: Uint8Array; contentType: string }): Promise<ItemsReading | null>;
}

/**
 * Chooses the reader from settings (spec §8.3). Gemini when a key is set; otherwise the fake reader on this
 * computer only, which the tests use; otherwise none, and the form just asks for the total.
 */
export function selectReceiptReader(vars: Record<string, string | undefined>): ReceiptReader | null {
  if (vars.GEMINI_API_KEY) return createGeminiReader({ apiKey: vars.GEMINI_API_KEY, model: vars.GEMINI_MODEL || undefined });
  if (vars.RECEIPT_FAKE_TOTAL) {
    if (vars.VERCEL) throw new Error('RECEIPT_FAKE_TOTAL is not allowed on Vercel');
    return createFakeReader(vars.RECEIPT_FAKE_TOTAL, vars.RECEIPT_FAKE_CURRENCY || undefined, vars.RECEIPT_FAKE_ITEMS || undefined);
  }
  return null;
}

let shared: { reader: ReceiptReader | null } | undefined;

/** The app's receipt reader, chosen on first use from the environment; null when none is set up. */
export function getReceiptReader(): ReceiptReader | null {
  shared ??= { reader: selectReceiptReader(Object.fromEntries(['GEMINI_API_KEY', 'GEMINI_MODEL', 'RECEIPT_FAKE_TOTAL', 'RECEIPT_FAKE_CURRENCY', 'RECEIPT_FAKE_ITEMS', 'VERCEL'].map(name => [name, env(name)]))) };
  return shared.reader;
}
