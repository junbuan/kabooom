import { describe, it, expect } from 'vitest';
import {
  DEMO_DISHES, DEMO_FRIENDS, DEMO_START_CLAIMS, DEMO_TOTAL_SEN, demoSplit, type DemoClaims,
} from '../../src/lib/landing-split';

// The landing page's live split runs Kabooom's own arithmetic on a small made-up bill, so what a visitor sees is what a real bill does.
const itemsSen = DEMO_DISHES.reduce((sum, dish) => sum + dish.amountMinor, 0);
const keys = DEMO_FRIENDS.map(friend => friend.key);

/** Every way the three friends can tick the five dishes: 2^15 of them. */
function* everyTicking(): Generator<DemoClaims> {
  const cells = DEMO_DISHES.length * keys.length;
  for (let bits = 0; bits < 2 ** cells; bits++) {
    const claims: DemoClaims = {};
    DEMO_DISHES.forEach((dish, d) => {
      claims[dish.id] = keys.filter((_, f) => (bits >> (d * keys.length + f)) & 1);
    });
    yield claims;
  }
}

describe('the demo bill', () => {
  it('has dishes that add up to less than the total, so there is a service charge and tax to share', () => {
    expect(itemsSen).toBeLessThan(DEMO_TOTAL_SEN);
    // Service charge 10% and SST 6% on the service-charged bill, as a Malaysian receipt adds them.
    expect(DEMO_TOTAL_SEN).toBe(Math.round(itemsSen * 1.1 * 1.06));
  });

  it('starts with every dish ticked by someone, and a spare sen to show', () => {
    for (const dish of DEMO_DISHES) expect(DEMO_START_CLAIMS[dish.id].length, dish.name).toBeGreaterThan(0);
    const start = demoSplit(DEMO_START_CLAIMS);
    expect(start.anyTicked).toBe(true);
    expect(start.people.some(person => person.extraSen > 0)).toBe(true);
  });

  it('has nothing in it that the landing page promises it does not do', () => {
    const words = DEMO_DISHES.map(dish => dish.name).join(' ');
    expect(words).not.toMatch(/drive|coming soon/i);
  });
});

describe('demoSplit', () => {
  it('adds up to the total to the sen, for every way of ticking the dishes', () => {
    for (const claims of everyTicking()) {
      const result = demoSplit(claims);
      const paid = result.people.reduce((sum, person) => sum + person.shareSen, 0);
      if (result.anyTicked) expect(paid, JSON.stringify(claims)).toBe(DEMO_TOTAL_SEN);
      else expect(paid).toBe(0);
    }
  });

  it('never asks someone who had nothing to pay, and never a negative amount', () => {
    for (const claims of everyTicking()) {
      for (const person of demoSplit(claims).people) {
        expect(person.shareSen).toBeGreaterThanOrEqual(0);
        if (person.mealSen === 0) expect(person.shareSen).toBe(0);
      }
    }
  });

  it('shows the spare sen as the part of a share above the whole sen below it', () => {
    for (const claims of everyTicking()) {
      const result = demoSplit(claims);
      if (!result.anyTicked) continue;
      const meals = result.people.reduce((sum, person) => sum + person.mealSen, 0);
      for (const person of result.people) {
        expect(person.shareSen - person.extraSen).toBe(Math.floor((DEMO_TOTAL_SEN * person.mealSen) / meals));
        expect(person.extraSen).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('divides a dish several people had among them, the spare sen going to the first listed', () => {
    // One dish of RM 12.50 had by all three: 4.17 + 4.17 + 4.16, so the meals differ by one sen.
    const result = demoSplit({ nasi: ['aina', 'fariq', 'mei'] });
    expect(result.people.map(person => person.mealSen)).toEqual([417, 417, 416]);
  });

  it('shares what nobody ticked like the service charge and tax', () => {
    // Only Mei ticks anything: she pays the whole bill, because everything else is shared by what people ate.
    const result = demoSplit({ nasi: ['mei'] });
    expect(result.people.find(person => person.key === 'mei')?.shareSen).toBe(DEMO_TOTAL_SEN);
    expect(result.unclaimedSen).toBe(itemsSen - 1250);
  });

  it('says so when nobody has ticked anything, instead of splitting by nothing', () => {
    const result = demoSplit({});
    expect(result.anyTicked).toBe(false);
    expect(result.people.every(person => person.shareSen === 0)).toBe(true);
  });

  it('keeps the friends in bill order, which settles whose dish gets the spare sen', () => {
    expect(demoSplit(DEMO_START_CLAIMS).people.map(person => person.key)).toEqual(keys);
  });
});
