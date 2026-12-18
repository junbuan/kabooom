import { mealsFromItems } from './bills/item-split';
import { splitByMeal } from './bills/split';

/**
 * The landing page's live split: a small made-up bill that visitors can tick through. It runs the same arithmetic Kabooom runs
 * on a real bill (a dish several people had is divided among them, then what is left of the total is shared in proportion to
 * what each ate), so what it shows is what a bill does. Nothing here imports `astro:*`, so the page renders it on the server and
 * the script re-runs it in the browser.
 */

/** In bill order, which settles whose dish gets a spare sen. */
export const DEMO_FRIENDS = [
  { key: 'aina', name: 'Aina' },
  { key: 'fariq', name: 'Fariq' },
  { key: 'mei', name: 'Mei' },
] as const;

export const DEMO_DISHES = [
  { id: 'roti', name: 'Roti canai, 4 pieces', amountMinor: 800 },
  { id: 'nasi', name: 'Nasi lemak ayam', amountMinor: 1250 },
  { id: 'mee', name: 'Mee goreng mamak', amountMinor: 950 },
  { id: 'teh', name: 'Teh tarik, 3 glasses', amountMinor: 1050 },
  { id: 'ikan', name: 'Ikan bakar to share', amountMinor: 2800 },
] as const;

/** The dishes come to RM 68.50; a 10% service charge, then 6% SST on that, makes RM 79.87 (a receipt's own rounding). */
export const DEMO_TOTAL_SEN = 7987;

/** Who ticked each dish, by dish id. */
export type DemoClaims = Record<string, string[]>;

export const DEMO_START_CLAIMS: DemoClaims = {
  roti: ['aina', 'fariq'],
  nasi: ['mei'],
  mee: ['fariq'],
  teh: ['aina', 'fariq', 'mei'],
  ikan: ['aina', 'mei'],
};

export interface DemoPerson {
  key: string;
  name: string;
  /** What they ate: their part of every dish they ticked. */
  mealSen: number;
  /** What they pay: their meal plus their part of everything else on the bill. */
  shareSen: number;
  /** How much of the share is a spare sen from rounding. The shares add up to the total exactly, so a few people carry one. */
  extraSen: number;
}

export interface DemoResult {
  people: DemoPerson[];
  /** False when nobody has ticked a dish: there is nothing to split by yet. */
  anyTicked: boolean;
  /** The price of the dishes nobody ticked, which is shared like the service charge and tax. */
  unclaimedSen: number;
}

export function demoSplit(claims: DemoClaims): DemoResult {
  const order = DEMO_FRIENDS.map(friend => friend.key as string);
  // Each dish's people in bill order, whatever order they were ticked in.
  const ticked = new Map(DEMO_DISHES.map(dish => [dish.id, order.filter(key => (claims[dish.id] ?? []).includes(key))]));
  const meals = mealsFromItems(DEMO_DISHES, ticked);
  const unclaimedSen = DEMO_DISHES.filter(dish => (ticked.get(dish.id) ?? []).length === 0).reduce((sum, dish) => sum + dish.amountMinor, 0);

  const eaters = DEMO_FRIENDS.filter(friend => (meals.get(friend.key) ?? 0) > 0).map(friend => ({ key: friend.key as string, mealSen: meals.get(friend.key) ?? 0 }));
  if (eaters.length === 0) {
    return { people: DEMO_FRIENDS.map(friend => ({ key: friend.key, name: friend.name, mealSen: 0, shareSen: 0, extraSen: 0 })), anyTicked: false, unclaimedSen };
  }

  const shares = splitByMeal(DEMO_TOTAL_SEN, eaters);
  const allMeals = eaters.reduce((sum, eater) => sum + eater.mealSen, 0);
  const people = DEMO_FRIENDS.map(friend => {
    const mealSen = meals.get(friend.key) ?? 0;
    const shareSen = shares.get(friend.key) ?? 0;
    // The whole sen below their exact share is what they'd pay without the rounding; the rest is the spare sen.
    const extraSen = mealSen > 0 ? shareSen - Math.floor((DEMO_TOTAL_SEN * mealSen) / allMeals) : 0;
    return { key: friend.key, name: friend.name, mealSen, shareSen, extraSen };
  });
  return { people, anyTicked: true, unclaimedSen };
}
