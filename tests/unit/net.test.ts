import { describe, it, expect } from 'vitest';
import { netBetweenPeople, type Netted, type Owing } from '../../src/lib/bills/net';
import { nettedLine, nettedNote } from '../../src/lib/bills/copy';

/** Netting what people owe each other (review #21). */

const owing = (from: string, to: string, amountSen: number): Owing => ({ fromKey: from, fromName: from.toUpperCase(), toKey: to, toName: to.toUpperCase(), amountSen });

describe('netBetweenPeople', () => {
  it('sets two people who owe each other against each other, once, from the side that owes more', () => {
    expect(netBetweenPeople([owing('fariq', 'aina', 5000), owing('aina', 'fariq', 3000)])).toEqual([
      { fromKey: 'fariq', fromName: 'FARIQ', toKey: 'aina', toName: 'AINA', netSen: 2000, owesSen: 5000, owedSen: 3000 },
    ]);
    // The same, whichever way round it is given.
    expect(netBetweenPeople([owing('aina', 'fariq', 3000), owing('fariq', 'aina', 5000)])).toHaveLength(1);
  });

  it('adds up several debts between the same two people first', () => {
    const [pair] = netBetweenPeople([owing('fariq', 'aina', 2000), owing('fariq', 'aina', 3000), owing('aina', 'fariq', 1000), owing('aina', 'fariq', 500)]);
    expect(pair).toMatchObject({ fromKey: 'fariq', toKey: 'aina', netSen: 3500, owesSen: 5000, owedSen: 1500 });
  });

  it('has nothing to say about a debt that only runs one way, or between different people', () => {
    expect(netBetweenPeople([owing('fariq', 'aina', 5000)])).toEqual([]);
    expect(netBetweenPeople([owing('fariq', 'aina', 5000), owing('aina', 'mei', 3000), owing('mei', 'fariq', 100)])).toEqual([]);
    expect(netBetweenPeople([])).toEqual([]);
  });

  it('calls two people square when they owe each other the same, naming the pair once', () => {
    const pairs = netBetweenPeople([owing('fariq', 'aina', 4000), owing('aina', 'fariq', 4000)]);
    expect(pairs).toEqual([{ fromKey: 'aina', fromName: 'AINA', toKey: 'fariq', toName: 'FARIQ', netSen: 0, owesSen: 4000, owedSen: 4000 }]);
  });

  it('lists the largest difference first, then by name', () => {
    const pairs = netBetweenPeople([
      owing('a', 'b', 1000), owing('b', 'a', 500),
      owing('c', 'd', 9000), owing('d', 'c', 1000),
      owing('e', 'f', 1000), owing('f', 'e', 500),
    ]);
    expect(pairs.map(pair => [pair.fromKey, pair.netSen])).toEqual([['c', 8000], ['a', 500], ['e', 500]]);
  });

  it('keeps people who are not on Kabooom apart by their own key', () => {
    // Two guests with the same name are two people; and a guest never owes back, so nothing nets.
    expect(netBetweenPeople([owing('guest:1', 'aina', 2000), owing('guest:2', 'aina', 3000)])).toEqual([]);
  });
});

describe('the wording', () => {
  const pair = (over: Partial<Netted> = {}): Netted => ({ fromKey: 'fariq', fromName: 'Fariq', toKey: 'aina', toName: 'Aina', netSen: 2000, owesSen: 5000, owedSen: 3000, ...over });

  it('speaks to the viewer when they are one of the two', () => {
    expect(nettedLine(pair(), 'fariq')).toBe('You owe Aina RM 20.00');
    expect(nettedLine(pair(), 'aina')).toBe('Fariq owes you RM 20.00');
    expect(nettedLine(pair(), 'mei')).toBe('Fariq owes Aina RM 20.00');
    expect(nettedLine(pair(), null)).toBe('Fariq owes Aina RM 20.00');
  });

  it('says what was set against what', () => {
    expect(nettedNote(pair(), 'fariq')).toBe('RM 50.00 you owe, less RM 30.00 owed to you');
    expect(nettedNote(pair(), 'aina')).toBe('RM 50.00 owed to you, less RM 30.00 you owe');
    expect(nettedNote(pair(), 'mei')).toBe('RM 50.00 owed, less RM 30.00 owed back');
  });

  it('says so when two people are square', () => {
    const square = pair({ netSen: 0, owesSen: 4000, owedSen: 4000 });
    expect(nettedLine(square, 'fariq')).toBe('You and Aina are square');
    expect(nettedLine(square, 'aina')).toBe('You and Fariq are square');
    expect(nettedLine(square, 'mei')).toBe('Fariq and Aina are square');
    expect(nettedNote(square, 'mei')).toBe('RM 40.00 each way cancels out');
  });
});
