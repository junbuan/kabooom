import { describe, it, expect } from 'vitest';
import {
  convertToSen, CURRENCIES, formatMinor, impliedRate, isSupportedCurrency, normalizeCurrency, ownTotalOf, parseMinor, parseMinorSum, plainMinor,
  rateDateText, rateText, scaleSen,
} from '../../src/lib/currency';

/** Bills in other currencies (spec §6.1, §6.2): reading, showing and converting amounts. */

describe('the currency list', () => {
  it('has ringgit first and the 29 others the European Central Bank publishes, sorted', () => {
    expect(CURRENCIES).toHaveLength(30);
    expect(CURRENCIES[0]).toEqual({ code: 'MYR', name: 'Malaysian Ringgit', decimals: 2 });
    const others = CURRENCIES.slice(1).map(currency => currency.code);
    expect(others).toEqual([...others].sort());
    expect(CURRENCIES.filter(currency => currency.decimals === 0).map(currency => currency.code).sort()).toEqual(['HUF', 'IDR', 'ISK', 'JPY', 'KRW']);
  });

  it('knows what it supports', () => {
    expect(isSupportedCurrency('CHF')).toBe(true);
    expect(isSupportedCurrency('MYR')).toBe(true);
    expect(isSupportedCurrency('NOK')).toBe(true);
    expect(isSupportedCurrency('XYZ')).toBe(false);
    expect(isSupportedCurrency('chf')).toBe(false);
  });
});

describe('parseMinor', () => {
  it.each([
    ['54.50', 'CHF', 5450], ['54,50', 'CHF', 5450], ['1,234.50', 'USD', 123450], ['12', 'EUR', 1200],
    ['RM 12.50', 'MYR', 1250], ['CHF 54.50', 'CHF', 5450],
    ['1,000', 'JPY', 1000], ['1000', 'JPY', 1000], ['50.000', 'IDR', 50000], ['1.250.000', 'IDR', 1250000],
    ['12.5', 'JPY', null], ['12,50', 'JPY', null], ['1000.50', 'KRW', null], ['', 'CHF', null], ['abc', 'CHF', null], ['-5', 'CHF', null],
  ])('parseMinor(%j, %s) is %j', (input, code, minor) => expect(parseMinor(input, code)).toBe(minor));
});

// Quick wins: a meal can be typed as a sum of what someone had. Each part is read as one amount is, then they are added in whole
// smallest units, so no fraction of a sen is ever lost.
describe('parseMinorSum', () => {
  it.each([
    ['18.90 + 6.50 + 3', 'MYR', 2840], ['18.90+6.50', 'MYR', 2540], ['RM 18.90 + RM 6.50', 'MYR', 2540],
    ['12,50 + 3,20', 'MYR', 1570], ['1,234.50 + 5', 'MYR', 123950], ['0.10 + 0.20', 'MYR', 30],
    ['54.50 + 10', 'CHF', 6450], ['1,200 + 800', 'JPY', 2000], ['50.000 + 25.000', 'IDR', 75000],
    // One amount reads as it always has.
    ['12.50', 'MYR', 1250], ['RM 12.50', 'MYR', 1250], ['1,000', 'JPY', 1000],
    // A "+" left at either end, or doubled, adds nothing: tapping + and then Save is easy to do.
    ['18.90 +', 'MYR', 1890], ['+ 18.90', 'MYR', 1890], ['18.90 + + 6.50', 'MYR', 2540],
  ])('parseMinorSum(%j, %s) is %j', (input, code, minor) => expect(parseMinorSum(input, code)).toBe(minor));

  it.each([
    ['', 'MYR'], ['+', 'MYR'], [' + + ', 'MYR'], ['18.90 + abc', 'MYR'], ['18.90 - 2', 'MYR'], ['2 x 5.50', 'MYR'],
    ['18.905 + 1', 'MYR'], ['12.5 + 100', 'JPY'], ['-5 + 10', 'MYR'],
  ])('refuses %j in %s', (input, code) => expect(parseMinorSum(input, code)).toBeNull());

  it('refuses a sum too big to add up safely, though each part on its own is fine', () => {
    expect(parseMinorSum(String(Number.MAX_SAFE_INTEGER), 'JPY')).toBe(Number.MAX_SAFE_INTEGER);
    expect(parseMinorSum(`${Number.MAX_SAFE_INTEGER} + 1`, 'JPY')).toBeNull();
  });
});

describe('formatMinor and plainMinor', () => {
  it.each([
    [5450, 'CHF', 'CHF 54.50', '54.50'], [100000, 'JPY', 'JPY 100,000', '100000'], [27550, 'MYR', 'RM 275.50', '275.50'], [5, 'USD', 'USD 0.05', '0.05'],
  ])('%d %s shows as %s and types as %s', (minor, code, shown, typed) => {
    expect(formatMinor(minor, code)).toBe(shown);
    expect(plainMinor(minor, code)).toBe(typed);
  });
});

describe('converting', () => {
  it('turns an amount into ringgit sen at a rate, to the nearest sen', () => {
    expect(convertToSen(5450, 'CHF', 4.9046)).toBe(26730);
    expect(convertToSen(100000, 'JPY', 0.026005)).toBe(260050);
    expect(convertToSen(1_000_000, 'IDR', 0.00022753)).toBe(22753);
    expect(convertToSen(1, 'JPY', 0.026005)).toBe(3);
  });

  it('scales an amount with its total, in integers', () => {
    expect(scaleSen(26730, 5450, 6000)).toBe(29428);
    expect(scaleSen(26730, 5450, 5450)).toBe(26730);
    // The product passes 2^53, and still comes out right.
    expect(scaleSen(9_999_999, 999_999_999, 999_999_998)).toBe(9_999_999);
  });

  it('works out the rate a bill was converted at', () => {
    expect(impliedRate(26730, 5450, 'CHF')).toBeCloseTo(4.9046, 4);
    expect(impliedRate(260050, 100000, 'JPY')).toBeCloseTo(0.026005, 6);
  });
});

describe('rateText and rateDateText', () => {
  it.each([
    ['CHF', 4.9046, '1 CHF = RM 4.9046'], ['JPY', 0.026005, '100 JPY = RM 2.6005'], ['IDR', 0.00022753, '1,000 IDR = RM 0.2275'], ['THB', 0.13, '1 THB = RM 0.1300'],
  ])('%s at %d reads %s', (code, rate, text) => expect(rateText(code, rate)).toBe(text));

  it('writes the day the rate was published', () => {
    expect(rateDateText('2026-12-04')).toBe('4 Dec');
    expect(rateDateText('2026-01-09')).toBe('9 Jan');
  });
});

describe('normalizeCurrency', () => {
  it.each([
    ['MYR', 'MYR'], ['rm', 'MYR'], ['Ringgit Malaysia', 'MYR'], ['MYR (RM)', 'MYR'], [' chf ', 'CHF'], ['NOK', 'NOK'],
    ['S$', null], ['', null], ['Swiss Franc', null],
  ])('%j is %j', (raw, code) => expect(normalizeCurrency(raw)).toBe(code));
});

describe('ownTotalOf', () => {
  it("is the bill's total in its own currency", () => {
    expect(ownTotalOf({ totalSen: 26730, foreignTotal: 5450 })).toBe(5450);
    expect(ownTotalOf({ totalSen: 27550, foreignTotal: null })).toBe(27550);
  });
});
