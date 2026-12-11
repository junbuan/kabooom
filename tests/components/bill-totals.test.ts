import { describe, it, expect } from 'vitest';
import { render, dom } from './helpers';
import BillTotals from '../../src/components/BillTotals.astro';

const totals = async (youOweSen: number, owedToYouSen: number) => (await render(BillTotals, { youOweSen, owedToYouSen })).trim();

describe('BillTotals', () => {
  it('shows what you owe in red and what is owed to you in green, each with its arrow, joined by a dot', async () => {
    const doc = dom(await totals(5989, 1200));
    const line = doc.querySelector('p.bill-totals');
    expect(line?.textContent).toBe('You owe RM 59.89 · Owed to you RM 12.00');
    expect(line?.querySelector('.owe svg')?.getAttribute('data-icon')).toBe('arrow-up-right');
    expect(line?.querySelector('.owed svg')?.getAttribute('data-icon')).toBe('arrow-down-left');
  });

  it.each([
    [5989, 0, 'You owe RM 59.89', '.owe', '.owed'],
    [0, 1200, 'Owed to you RM 12.00', '.owed', '.owe'],
  ])('with only one half (%i, %i) shows just that half, with no stray dot and no empty half', async (oweSen, owedSen, words, shown, absent) => {
    const doc = dom(await totals(oweSen, owedSen));
    const line = doc.querySelector('p.bill-totals');
    expect(line?.textContent).toBe(words);
    expect(line?.textContent).not.toContain('·');
    expect(line?.querySelector(shown)).not.toBeNull();
    expect(line?.querySelector(absent)).toBeNull();
  });

  it('shows nothing at all when nothing is owed either way, not even an empty paragraph', async () => {
    expect(await totals(0, 0)).toBe('');
  });
});
