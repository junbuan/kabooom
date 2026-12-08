import { describe, it, expect } from 'vitest';
import { blockersMessage, deletedEmail, titlesText } from '../../src/lib/account-deletion';

/** What a refused account deletion says (review #19). */

const events = (...titles: string[]) => titles.map((title, i) => ({ id: `e${i}`, title }));

describe('titlesText', () => {
  it('names up to three events, and counts the rest', () => {
    expect(titlesText(['Steamboat Night'])).toBe('"Steamboat Night"');
    expect(titlesText(['Steamboat Night', 'Penang trip'])).toBe('"Steamboat Night" and "Penang trip"');
    expect(titlesText(['A', 'B', 'C'])).toBe('"A", "B" and "C"');
    expect(titlesText(['A', 'B', 'C', 'D'])).toBe('"A", "B", "C" and 1 more');
    expect(titlesText(['A', 'B', 'C', 'D', 'E', 'F'])).toBe('"A", "B", "C" and 3 more');
  });
});

describe('blockersMessage', () => {
  it('is empty when nothing is in the way', () => {
    expect(blockersMessage({ organising: [], money: [] })).toBe('');
  });

  it('says what to do about events they organise, for one and for several', () => {
    expect(blockersMessage({ organising: events('Penang weekend'), money: [] }))
      .toBe('You organise "Penang weekend", with other people in it. Hand it over to someone else, or delete it, first.');
    expect(blockersMessage({ organising: events('Penang weekend', 'Karaoke'), money: [] }))
      .toBe('You organise "Penang weekend" and "Karaoke", with other people in them. Hand each over to someone else, or delete them, first.');
  });

  it('says what to do about money', () => {
    expect(blockersMessage({ organising: [], money: events('Hotpot', 'Karaoke', 'Brunch', 'Picnic') }))
      .toBe(`You're still on a bill in "Hotpot", "Karaoke", "Brunch" and 1 more that isn't settled. Once it's all paid up, you can delete your account.`);
  });
});

describe('deletedEmail', () => {
  it('is one address per account, in a domain mail can never reach', () => {
    expect(deletedEmail('AbC123xYz789')).toBe('deleted-abc123xyz789@deleted.invalid');
    expect(deletedEmail('one')).not.toBe(deletedEmail('two'));
  });
});
