import { formatAmount, parseAmount, plainAmount } from './money';

/**
 * Bills in other currencies (spec §6.1, §6.2). Pure, with no server imports, so browser scripts can use it.
 * Amounts are whole units of a currency's smallest denomination ("minor" units): sen for ringgit, centimes
 * for francs, whole yen for yen. A bill's `total_sen` is always ringgit; the same amount in the bill's own
 * currency is `foreign_total`.
 */

export interface Currency { code: string; name: string; decimals: 0 | 2 }

export const RINGGIT = 'MYR';
/** The largest total in another currency, in its smallest unit. The ringgit limit is the real guard. */
export const MAX_FOREIGN_MINOR = 999_999_999;

const NAMES: Record<string, string> = {
  AUD: 'Australian Dollar', BRL: 'Brazilian Real', CAD: 'Canadian Dollar', CHF: 'Swiss Franc', CNY: 'Chinese Renminbi Yuan',
  CZK: 'Czech Koruna', DKK: 'Danish Krone', EUR: 'Euro', GBP: 'British Pound', HKD: 'Hong Kong Dollar', HUF: 'Hungarian Forint',
  IDR: 'Indonesian Rupiah', ILS: 'Israeli New Shekel', INR: 'Indian Rupee', ISK: 'Icelandic Króna', JPY: 'Japanese Yen',
  KRW: 'South Korean Won', MXN: 'Mexican Peso', NOK: 'Norwegian Krone', NZD: 'New Zealand Dollar', PHP: 'Philippine Peso',
  PLN: 'Polish Złoty', RON: 'Romanian Leu', SEK: 'Swedish Krona', SGD: 'Singapore Dollar', THB: 'Thai Baht', TRY: 'Turkish Lira',
  USD: 'United States Dollar', ZAR: 'South African Rand',
};
/** Entered and shown as whole numbers: nobody prints their fractions, though the international standard gives HUF and IDR two. */
const WHOLE_NUMBER = new Set(['HUF', 'IDR', 'ISK', 'JPY', 'KRW']);

/** Ringgit first, then the other 29 the European Central Bank publishes, by code. */
export const CURRENCIES: readonly Currency[] = [
  { code: RINGGIT, name: 'Malaysian Ringgit', decimals: 2 },
  ...Object.keys(NAMES).sort().map((code): Currency => ({ code, name: NAMES[code], decimals: WHOLE_NUMBER.has(code) ? 0 : 2 })),
];

const BY_CODE = new Map(CURRENCIES.map(currency => [currency.code, currency]));

export const currencyOf = (code: string): Currency | undefined => BY_CODE.get(code);
export const isSupportedCurrency = (code: string): boolean => BY_CODE.has(code);

function decimalsOf(code: string): 0 | 2 {
  const currency = BY_CODE.get(code);
  if (!currency) throw new Error(`Unsupported currency ${code}`);
  return currency.decimals;
}

// Whole numbers: digits, with optional groups of three after a "," or a ".": "1,000" and "50.000" are both thousands.
const WHOLE = /^(?:\d{1,3}(?:[,.]\d{3})+|\d+)$/;

/**
 * Reads an amount typed or printed in `code`: whole smallest units, or null when it isn't a plain, non-negative
 * amount. Two-decimal currencies read as ringgit does ("12.50", "12,50", "1,234.50"); whole-number ones refuse any
 * fraction, and a "." or "," followed by exactly three digits is a thousands separator.
 */
export function parseMinor(input: string, code: string): number | null {
  const text = input.trim().replace(new RegExp(`^${code}\\s?`, 'i'), '');
  if (decimalsOf(code) === 2) return parseAmount(text);
  if (!WHOLE.test(text)) return null;
  const minor = Number(text.replaceAll(',', '').replaceAll('.', ''));
  return Number.isSafeInteger(minor) ? minor : null;
}

/**
 * Reads a meal typed as a sum of what someone had, "18.90 + 6.50 + 3", in `code`'s smallest units: each part is read as
 * `parseMinor` reads one amount, then they are added. A "+" at either end or doubled adds nothing ("18.90 +" is 18.90: tapping +
 * and then Save is easy to do). Null when any part isn't an amount, when there is none, or when the sum is too big to add safely.
 */
export function parseMinorSum(input: string, code: string): number | null {
  const parts = input.split('+').map(part => part.trim()).filter(part => part !== '');
  if (parts.length === 0) return null;
  let sum = 0;
  for (const part of parts) {
    const minor = parseMinor(part, code);
    if (minor === null) return null;
    sum += minor;
  }
  return Number.isSafeInteger(sum) ? sum : null;
}

/** Shows an amount with its currency: "RM 275.50", "CHF 54.50", "JPY 100,000". */
export function formatMinor(minor: number, code: string): string {
  if (code === RINGGIT) return formatAmount(minor);
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(minor);
  if (decimalsOf(code) === 0) return `${sign}${code} ${abs.toLocaleString('en-US')}`;
  return `${sign}${code} ${Math.floor(abs / 100).toLocaleString('en-US')}.${String(abs % 100).padStart(2, '0')}`;
}

/** An amount as an amount box takes it: "54.50", "100000", without the code or thousands commas. */
export function plainMinor(minor: number, code: string): string {
  if (code === RINGGIT) return plainAmount(minor);
  if (decimalsOf(code) === 0) return String(minor);
  return `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, '0')}`;
}

/** A bill's total in its own currency: `foreignTotal`, or `totalSen` for a ringgit bill. */
export const ownTotalOf = (bill: { totalSen: number; foreignTotal: number | null }): number => bill.foreignTotal ?? bill.totalSen;

/** The ringgit sen an amount in `code` comes to at `rate` (ringgit per one unit), to the nearest sen. */
export function convertToSen(minor: number, code: string, rate: number): number {
  return Math.round(minor / 10 ** decimalsOf(code) * rate * 100);
}

/** `sen × toMinor ÷ fromMinor`, rounded half up, in integers: the product can pass 2^53. */
export function scaleSen(sen: number, fromMinor: number, toMinor: number): number {
  const divisor = BigInt(fromMinor);
  return Number((BigInt(sen) * BigInt(toMinor) * 2n + divisor) / (divisor * 2n));
}

/** The rate a bill was converted at: ringgit per one unit of `code`, worked out from its two amounts. */
export function impliedRate(sen: number, minor: number, code: string): number {
  return sen / 100 / (minor / 10 ** decimalsOf(code));
}

/**
 * "1 CHF = RM 4.9046". For a currency worth under RM 0.10 a unit the rate is per 100 or per 1,000 units, so the
 * figure is readable: "100 JPY = RM 2.6005", "1,000 IDR = RM 0.2275".
 */
export function rateText(code: string, rate: number): string {
  const units = rate >= 0.1 ? 1 : rate * 100 >= 0.1 ? 100 : 1000;
  return `${units.toLocaleString('en-US')} ${code} = RM ${(rate * units).toFixed(4)}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "4 Dec" from "2026-12-04". Anything else comes back as it was. */
export function rateDateText(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 12) return iso;
  return `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]}`;
}

const RINGGIT_NAME = /^(?:RM|MYR)$|\bMYR\b|RINGGIT/;

/**
 * A currency as a model or a person may write it, as a code: ringgit however it's spelled ("RM", "MYR (RM)",
 * "Ringgit Malaysia"), any other three letters as themselves (supported or not), anything else null.
 */
export function normalizeCurrency(raw: string): string | null {
  const text = raw.trim().toUpperCase();
  if (RINGGIT_NAME.test(text)) return RINGGIT;
  return /^[A-Z]{3}$/.test(text) ? text : null;
}
