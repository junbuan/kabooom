import { describe, it, expect } from 'vitest';
import { itemPortions, mealsFromItems, parseItemLines, MAX_ITEM_NAME } from '../../src/lib/bills/item-split';
import { splitByMeal } from '../../src/lib/bills/split';

/** Splitting a bill by item (Spec §3.2, §5): to the sen, in bill order. */

const sum = (values: Iterable<number>) => [...values].reduce((a, b) => a + b, 0);

describe('itemPortions: one dish among those who had it', () => {
  it('gives the whole price to a single person', () => {
    expect(itemPortions(3800, ['aina'])).toEqual(new Map([['aina', 3800]]));
  });

  it('splits evenly when it divides evenly', () => {
    expect(itemPortions(3000, ['aina', 'fariq', 'mei'])).toEqual(new Map([['aina', 1000], ['fariq', 1000], ['mei', 1000]]));
  });

  it('gives each the whole sen below an equal share, and the spare sen one each to the first in order', () => {
    expect(itemPortions(1000, ['aina', 'fariq', 'mei'])).toEqual(new Map([['aina', 334], ['fariq', 333], ['mei', 333]]));
    expect(itemPortions(1001, ['aina', 'fariq', 'mei'])).toEqual(new Map([['aina', 334], ['fariq', 334], ['mei', 333]]));
    // The order given is the bill order: whoever is first gets the extra sen.
    expect(itemPortions(1000, ['mei', 'fariq', 'aina'])).toEqual(new Map([['mei', 334], ['fariq', 333], ['aina', 333]]));
  });

  it('always adds up to the price', () => {
    for (const price of [1, 2, 3, 99, 100, 101, 999_999, 9_999_999]) {
      for (const people of [1, 2, 3, 4, 7, 10, 13]) {
        const keys = Array.from({ length: people }, (_, i) => `p${i}`);
        const portions = itemPortions(price, keys);
        expect(sum(portions.values()), `${price} among ${people}`).toBe(price);
        // No one's portion is more than a sen from anyone else's.
        const values = [...portions.values()];
        expect(Math.max(...values) - Math.min(...values)).toBeLessThanOrEqual(1);
      }
    }
  });

  it('lets someone who ticked twice count once, and nobody get a share of nothing', () => {
    expect(itemPortions(900, ['aina', 'aina', 'fariq'])).toEqual(new Map([['aina', 450], ['fariq', 450]]));
    expect(itemPortions(900, [])).toEqual(new Map());
  });
});

describe('mealsFromItems: what each person had', () => {
  const items = [{ id: 'soup', amountMinor: 3800 }, { id: 'rice', amountMinor: 1850 }, { id: 'tea', amountMinor: 1000 }];

  it('adds up what each person ticked, a shared dish divided among those who had it', () => {
    const claims = new Map([['soup', ['aina', 'fariq']], ['rice', ['aina']], ['tea', ['fariq']]]);
    expect(mealsFromItems(items, claims)).toEqual(new Map([['aina', 1900 + 1850], ['fariq', 1900 + 1000]]));
  });

  it('leaves out an item nobody ticked, and anyone who ticked nothing', () => {
    const claims = new Map([['soup', ['aina']]]);
    expect(mealsFromItems(items, claims)).toEqual(new Map([['aina', 3800]]));
    expect(mealsFromItems(items, new Map())).toEqual(new Map());
  });

  it('ignores a tick for an item that is not on the list', () => {
    expect(mealsFromItems(items, new Map([['ghost', ['aina']], ['tea', ['aina']]]))).toEqual(new Map([['aina', 1000]]));
  });

  it('adds up to exactly what was ticked, for many random bills', () => {
    // A small deterministic generator, so a failure can be reproduced.
    let seed = 20261208;
    const next = (below: number) => {
      seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296;
      return seed % below;
    };
    for (let round = 0; round < 300; round++) {
      const people = Array.from({ length: 1 + next(20) }, (_, i) => `p${i}`);
      const list = Array.from({ length: 1 + next(25) }, (_, i) => ({ id: `i${i}`, amountMinor: 1 + next(next(4) === 0 ? 5_000_000 : 6000) }));
      const claims = new Map<string, string[]>();
      let ticked = 0;
      for (const item of list) {
        const chosen = people.filter(() => next(3) === 0);
        if (chosen.length > 0) {
          claims.set(item.id, chosen);
          ticked += item.amountMinor;
        }
      }
      const meals = mealsFromItems(list, claims);
      expect(sum(meals.values()), `round ${round}`).toBe(ticked);
      // A dish of one unit shared by two leaves one of them with nothing for it: a whole number, never below nought.
      for (const meal of meals.values()) expect(Number.isInteger(meal) && meal >= 0).toBe(true);
    }
  });

  it('turns dishes into meals that close like any typed meals', () => {
    // The design's example, RM 275.50 among five, as dishes. Closing only ever sees the meals.
    const list = [
      { id: 'soup', amountMinor: 4000 }, { id: 'beef', amountMinor: 6000 }, { id: 'prawns', amountMinor: 5000 },
      { id: 'veg', amountMinor: 3000 }, { id: 'tea', amountMinor: 2000 }, { id: 'rice', amountMinor: 2000 }, { id: 'dessert', amountMinor: 2000 },
    ];
    const order = ['aina', 'fariq', 'junhao', 'mei', 'lim'];
    const claims = new Map([
      ['soup', ['aina', 'fariq']],           // 20.00 each
      ['beef', ['aina', 'junhao']],          // 30.00 each
      ['prawns', ['fariq', 'junhao']],       // 25.00 each
      ['veg', ['mei', 'lim']],               // 15.00 each
      ['tea', ['aina']],                     // 20.00
      ['rice', ['mei', 'lim']],              // 10.00 each
      ['dessert', ['fariq', 'mei', 'lim']],  // 6.67, 6.67 and 6.66: the first two get the spare sen
    ]);
    const meals = mealsFromItems(list, claims);
    expect([...meals.entries()]).toEqual([['aina', 7000], ['fariq', 4500 + 667], ['junhao', 5500], ['mei', 1500 + 1000 + 667], ['lim', 1500 + 1000 + 666]]);
    expect(sum(meals.values())).toBe(24000);
    // The RM 35.50 left over (service charge and tax) is shared in proportion, and every sen is given out.
    const shares = splitByMeal(27550, order.map(key => ({ key, mealSen: meals.get(key)! })));
    expect(sum(shares.values())).toBe(27550);
    for (const key of order) expect(shares.get(key)!).toBeGreaterThanOrEqual(meals.get(key)!);
  });
});

describe('parseItemLines: typed or pasted, one to a line', () => {
  const read = (text: string, currency = 'MYR') => parseItemLines(text, currency);

  it('reads a name and a price at the end of each line, in order', () => {
    expect(read('Tom yum 38.00\nFried rice 18.50\nTeh tarik 4')).toEqual({
      items: [{ name: 'Tom yum', amountMinor: 3800 }, { name: 'Fried rice', amountMinor: 1850 }, { name: 'Teh tarik', amountMinor: 400 }],
    });
  });

  it('takes a colon or dash before the price, and RM before or after it', () => {
    expect(read('Tom yum: 38.00\nBeef - RM 62.00\nMala soup base RM25.00\nPrawn paste 28.50 RM')).toEqual({
      items: [
        { name: 'Tom yum', amountMinor: 3800 }, { name: 'Beef', amountMinor: 6200 },
        { name: 'Mala soup base', amountMinor: 2500 }, { name: 'Prawn paste', amountMinor: 2850 },
      ],
    });
  });

  it('keeps a quantity in the name, and reads thousands and decimal commas', () => {
    expect(read('2 x Beer 24.00\nWagyu 1,250.00\nTea 12,50')).toEqual({
      items: [{ name: '2 x Beer', amountMinor: 2400 }, { name: 'Wagyu', amountMinor: 125000 }, { name: 'Tea', amountMinor: 1250 }],
    });
  });

  it('ignores blank lines, odd spacing and Windows line ends', () => {
    expect(read('  Tom yum   38.00  \r\n\r\n\n   Rice 5.00\r\n')).toEqual({
      items: [{ name: 'Tom yum', amountMinor: 3800 }, { name: 'Rice', amountMinor: 500 }],
    });
    expect(read('')).toEqual({ items: [] });
    expect(read('  \n \n')).toEqual({ items: [] });
  });

  it("reads a bill's own currency: francs with or without CHF, and yen with no fraction", () => {
    expect(read('Fondue CHF 24.50\nWine 18.00 CHF\nBread 4.5', 'CHF')).toEqual({
      items: [{ name: 'Fondue', amountMinor: 2450 }, { name: 'Wine', amountMinor: 1800 }, { name: 'Bread', amountMinor: 450 }],
    });
    expect(read('Ramen 1,200\nGyoza JPY 650', 'JPY')).toEqual({ items: [{ name: 'Ramen', amountMinor: 1200 }, { name: 'Gyoza', amountMinor: 650 }] });
    expect(read('Ramen 12.5', 'JPY')).toMatchObject({ error: expect.stringContaining('Line 1') });
  });

  it('names the first line that cannot be read, and saves nothing from the others', () => {
    expect(read('Tom yum 38.00\nRoti canai\nRice 5.00')).toEqual({ error: 'Line 2 ("Roti canai") needs a price at the end, like 12.50.' });
    expect(read('Teh 0.00')).toEqual({ error: 'Line 1 ("Teh 0.00") has a price of nothing. Leave it out, or give it one.' });
    expect(read('12.50')).toEqual({ error: 'Line 1 ("12.50") needs what it was before the price.' });
    expect(read(`${'a'.repeat(MAX_ITEM_NAME + 1)} 5.00`)).toMatchObject({ error: `Line 1 has a name over ${MAX_ITEM_NAME} characters.` });
  });

  it('keeps a long line short in the message that names it', () => {
    const long = `${'x'.repeat(90)} no price`;
    const result = read(long) as { error: string };
    expect(result.error.startsWith('Line 1 ("')).toBe(true);
    expect(result.error.length).toBeLessThan(90);
  });
});
