import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { copyValuesOf, MAX_COPY_VALUES, numberIn } from '../../src/lib/bills/pay-copy';
import { COPIED_MS, initCopyText } from '../../src/scripts/copy-text';

/** What there is to copy in "How to pay me": the number on each line, as a banking app takes it. */

describe('numberIn', () => {
  it.each([
    ['DuitNow 012-345 6789', '0123456789'],
    ['Maybank 1140 1234 5678', '114012345678'],
    ['Bank: CIMB 7612345678 (Aina)', '7612345678'],
    ['DuitNow +6012-345 6789', '+60123456789'],
    ['012 345 6789', '0123456789'],
    // The longest run, when a line has more than one.
    ['Call 012-345 6789 or pay to 1140 1234 5678', '114012345678'],
  ])('finds %j as %j', (line, value) => expect(numberIn(line)).toBe(value));

  it.each(['', 'DuitNow QR below', 'Ask Aina', 'Cash is fine, RM 12', 'Unit 12', 'Room 1234'])('finds nothing in %j', line => expect(numberIn(line)).toBeNull());
});

describe('copyValuesOf', () => {
  it('gives the number on each line, in order, once each, and skips lines with none', () => {
    expect(copyValuesOf('DuitNow 012-345 6789\nMaybank 1140 1234 5678\nOr cash\r\nDuitNow 012-345 6789')).toEqual(['0123456789', '114012345678']);
    expect(copyValuesOf('')).toEqual([]);
    expect(copyValuesOf('Cash only')).toEqual([]);
  });
  it('offers at most six', () => {
    const many = Array.from({ length: 9 }, (_, i) => `Account ${1000000 + i}`).join('\n');
    expect(copyValuesOf(many)).toHaveLength(MAX_COPY_VALUES);
  });
});

describe('initCopyText', () => {
  let write: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.useFakeTimers();
    write = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    document.body.innerHTML = '<button type="button" data-copy-text="157.43" hidden>Copy amount</button>';
  });
  afterEach(() => { vi.useRealTimers(); Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }); });

  it('shows a button where the browser can copy, copies exactly its text, says Copied, and goes back', async () => {
    initCopyText();
    const button = document.querySelector('button')!;
    expect(button.hidden).toBe(false);
    button.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(write).toHaveBeenCalledWith('157.43');
    expect(button.textContent).toBe('Copied');
    await vi.advanceTimersByTimeAsync(COPIED_MS);
    expect(button.textContent).toBe('Copy amount');
  });

  it('leaves the button hidden where nothing can be copied, and is made once', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    initCopyText();
    expect(document.querySelector('button')!.hidden).toBe(true);
  });

  it('says so when the copy is refused', async () => {
    write.mockRejectedValueOnce(new Error('denied'));
    initCopyText();
    initCopyText();
    const button = document.querySelector('button')!;
    button.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(write).toHaveBeenCalledTimes(1);
    expect(button.textContent).toBe('Select it and copy');
  });
});
