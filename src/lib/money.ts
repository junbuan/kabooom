/**
 * Money is whole sen everywhere (RM 12.50 is 1250). Floating point never touches an amount.
 */

/** The largest bill total Kabooom accepts: RM 99,999.99. */
export const MAX_TOTAL_SEN = 9_999_999;

// Digits with optional comma groups of three ("1,234"), then up to two decimal places.
const AMOUNT = /^(\d{1,3}(?:,\d{3})+|\d+)?(?:\.(\d{1,2}))?$/;
// A single comma followed by one or two digits can't be a thousands separator, so it is a decimal comma:
// "12,50" is RM 12.50, as phones set to some regions type it. Never RM 1,250.
const DECIMAL_COMMA = /^(\d+),(\d{1,2})$/;

/**
 * Reads an amount someone typed or a receipt printed: "12", "12.5", "RM 12.50", "1,234.50", "12,50".
 * Returns whole sen, or null when it isn't a plain, non-negative amount. Ranges are checked by the rules.
 */
export function parseAmount(input: string): number | null {
  const text = input.trim().replace(/^rm\s?/i, '').replace(DECIMAL_COMMA, '$1.$2');
  const match = AMOUNT.exec(text);
  if (!match || !/\d/.test(text)) return null;
  const ringgit = Number((match[1] ?? '0').replaceAll(',', ''));
  const sen = Number((match[2] ?? '').padEnd(2, '0'));
  const total = ringgit * 100 + sen;
  return Number.isSafeInteger(total) ? total : null;
}

/** Shows an amount as "RM 1,234.50". A negative amount reads "-RM 12.00". */
export function formatAmount(sen: number): string {
  const sign = sen < 0 ? '-' : '';
  const abs = Math.abs(sen);
  const ringgit = Math.floor(abs / 100).toLocaleString('en-US');
  return `${sign}RM ${ringgit}.${String(abs % 100).padStart(2, '0')}`;
}

/** An amount as an amount box takes it: "1234.50", without "RM" or thousands commas. */
export function plainAmount(sen: number): string {
  return formatAmount(sen).replace('RM ', '').replaceAll(',', '');
}
