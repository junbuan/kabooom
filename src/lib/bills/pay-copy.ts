/**
 * What there is to copy in someone's "How to pay me": an account number or a phone number for DuitNow, with the label left behind, so
 * it can be pasted into a banking app. One value for each line that has one, in order, without repeats; a line with no number in it
 * (a note, "DuitNow QR below") has nothing to copy.
 */

/** A run of digits, with spaces and hyphens between them, that is long enough to be an account or phone number; a leading + stays. */
const NUMBER = /\+?\d[\d \-]{5,}\d/g;
export const MAX_COPY_VALUES = 6;

/** The number in one line, as banking apps take it: digits only (and a leading +), the longest if the line has several; null without one. */
export function numberIn(line: string): string | null {
  const found = (line.match(NUMBER) ?? []).map(run => run.replace(/[ -]/g, ''));
  if (found.length === 0) return null;
  return found.reduce((best, run) => (run.replace('+', '').length > best.replace('+', '').length ? run : best));
}

/** The values to offer a Copy button for, from a "How to pay me" note of one way to pay on each line. */
export function copyValuesOf(payDetails: string): string[] {
  const values: string[] = [];
  for (const line of payDetails.split(/\r?\n/)) {
    const value = numberIn(line);
    if (value !== null && !values.includes(value)) values.push(value);
  }
  return values.slice(0, MAX_COPY_VALUES);
}
