import { describe, it, expect } from 'vitest';
import { namesLine, planExcerpt, spentLine, standingLine, type EventRecap } from '../../src/lib/recap';

const recap = (over: Partial<EventRecap> = {}): EventRecap =>
  ({ names: [], planExcerpt: '', billCount: 2, spentSen: 31240, openCount: 0, youOweSen: 0, owedToYouSen: 0, ...over });

describe('the History card', () => {
  it('names up to eight people', () => {
    expect(namesLine(['Aina', 'Fariq', 'Sam'])).toBe('Aina, Fariq, Sam');
    const eleven = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'];
    expect(namesLine(eleven)).toBe('A, B, C, D, E, F, G, H + 3 more');
  });
  it('counts bills and what was spent', () => {
    expect(spentLine({ billCount: 1, spentSen: 3000 })).toBe('1 bill · RM 30.00 spent');
    expect(spentLine({ billCount: 2, spentSen: 31240 })).toBe('2 bills · RM 312.40 spent');
  });
  it.each([
    [{ billCount: 0, spentSen: 0 }, 'No bills'],
    [{}, 'All settled'],
    [{ youOweSen: 1200 }, 'You owe RM 12.00'],
    [{ owedToYouSen: 500, openCount: 1 }, "You're owed RM 5.00 · 1 bill still open"],
    [{ youOweSen: 100, owedToYouSen: 200, openCount: 2 }, "You owe RM 1.00 · You're owed RM 2.00 · 2 bills still open"],
  ])('says where you stand: %j', (over, line) => expect(standingLine(recap(over))).toBe(line));
  it('keeps the start of a plan', () => {
    expect(planExcerpt('')).toBe('');
    expect(planExcerpt('One\nTwo')).toBe('One\nTwo');
    expect(planExcerpt('One\nTwo\nThree\nFour')).toBe('One\nTwo\nThree…');
    expect(planExcerpt('x'.repeat(300))).toBe(`${'x'.repeat(240)}…`);
  });
});
