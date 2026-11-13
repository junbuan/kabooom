import { describe, it, expect } from 'vitest';
import { parseAmount, formatAmount, plainAmount } from '../../src/lib/money';

describe('parseAmount', () => {
  it.each([
    ['12', 1200], ['12.5', 1250], ['12.50', 1250], ['RM 12.50', 1250], ['RM12.50', 1250], ['rm 12.50', 1250],
    ['  1,234.50 ', 123450], ['0', 0], ['0.05', 5], ['.5', 50], ['275.50', 27550], ['9,999,999.99', 999999999],
  ])('%j is %i sen', (input, sen) => expect(parseAmount(input)).toBe(sen));
  it.each(['', '  ', '-5', '12.505', '12,50', '1,23', '12a', 'RM', '1 234', '12..5', '1,2345.00', 'Infinity', '1e3', '0x10'])(
    'refuses %j', input => expect(parseAmount(input)).toBeNull());
});

describe('formatAmount', () => {
  it.each([[0, 'RM 0.00'], [5, 'RM 0.05'], [1250, 'RM 12.50'], [123450, 'RM 1,234.50'], [27550, 'RM 275.50'], [-1200, '-RM 12.00']])(
    '%i sen is %j', (sen, text) => expect(formatAmount(sen)).toBe(text));
});

describe('plainAmount', () => {
  it.each([[27550, '275.50'], [123450, '1234.50'], [5, '0.05'], [0, '0.00'], [9_999_999, '99999.99']])(
    '%i sen is %s in an amount box', (sen, text) => expect(plainAmount(sen)).toBe(text));
});
