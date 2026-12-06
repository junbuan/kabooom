import { describe, it, expect } from 'vitest';
import { scanAnswer } from '../../src/lib/receipts/answer';

/** What the scan route tells the Add a bill form (spec §6.7): the total as its Total box takes it, in its own currency. */

describe('scanAnswer', () => {
  it('gives a reading as the Total box takes it, with its currency', () => {
    expect(scanAnswer({ total: 5450, currency: 'CHF', merchant: 'Berghotel' })).toEqual({ total: '54.50', currency: 'CHF', merchant: 'Berghotel' });
    expect(scanAnswer({ total: 27550, currency: 'MYR', merchant: null })).toEqual({ total: '275.50', currency: 'MYR', merchant: null });
  });

  it('gives a whole-number currency without decimals', () => {
    expect(scanAnswer({ total: 1000, currency: 'JPY', merchant: null })).toEqual({ total: '1000', currency: 'JPY', merchant: null });
  });

  it('names a currency that cannot be converted, and says when nothing could be read', () => {
    expect(scanAnswer({ unsupportedCurrency: 'VND' })).toEqual({ unsupportedCurrency: 'VND' });
    expect(scanAnswer(null)).toEqual({ unreadable: true });
  });
});
