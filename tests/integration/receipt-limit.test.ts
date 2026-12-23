import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser } from './helpers/people';
import { MAX_READINGS, READINGS_WINDOW_MS, countReading } from '../../src/lib/receipts/limit';

/** How many receipts one person may have read in a short while. Everyone on Kabooom shares one allowance with Google. */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const NOW = new Date('2026-12-22T12:00:00Z');
const after = (ms: number) => new Date(NOW.getTime() + ms);

describe('countReading', () => {
  it('lets a table of receipts through, refuses more, and starts again ten minutes after the first', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    for (let i = 0; i < MAX_READINGS; i++) expect(await countReading(t.db, aina.id, after(i * 1000))).toBe(true);
    expect(await countReading(t.db, aina.id, after(MAX_READINGS * 1000))).toBe(false);
    // Each person has their own count.
    expect(await countReading(t.db, fariq.id, after(MAX_READINGS * 1000))).toBe(true);
    // Trying again meanwhile doesn't put the end off.
    expect(await countReading(t.db, aina.id, after(READINGS_WINDOW_MS - 1))).toBe(false);
    expect(await countReading(t.db, aina.id, after(READINGS_WINDOW_MS))).toBe(true);
    expect(await countReading(t.db, aina.id, after(READINGS_WINDOW_MS + 1))).toBe(true);
  });

  it('gives the last reading to one of two asked for at the same moment', async () => {
    const mei = await addUser(t.db, 'Mei');
    for (let i = 0; i < MAX_READINGS - 1; i++) await countReading(t.db, mei.id, NOW);
    const both = await Promise.all([countReading(t.db, mei.id, NOW), countReading(t.db, mei.id, NOW)]);
    expect(both.sort()).toEqual([false, true]);
  });

  // The sign-in library keeps its counts in the same table, and clears out rows older than its longest window, ten minutes.
  it('keeps no count for longer than the sign-in library does', () => expect(READINGS_WINDOW_MS).toBeLessThanOrEqual(600_000));
});
