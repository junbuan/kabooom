import { test, expect } from '@playwright/test';
import { AINA } from './helpers';

/** Bills in other currencies (spec §6): today's rate, the forms, the bill page and receipts. */

test.describe('rates', () => {
  test.use({ storageState: AINA });

  test("answers signed-in people with today's rate and how to write it", async ({ page }) => {
    const response = await page.request.get('/api/rates?from=CHF');
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ rate: 4.9046, date: '2026-12-04', text: '1 CHF = RM 4.9046', dateText: '4 Dec' });
    expect(response.headers()['cache-control']).toBe('no-store');
  });

  test('says when there is no rate, and refuses ringgit and unknown currencies', async ({ page }) => {
    expect((await page.request.get('/api/rates?from=NOK')).status()).toBe(503);
    expect((await page.request.get('/api/rates?from=MYR')).status()).toBe(400);
    expect((await page.request.get('/api/rates?from=XYZ')).status()).toBe(400);
    expect((await page.request.get('/api/rates')).status()).toBe(400);
  });
});
