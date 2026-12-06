import { test, expect, type Browser, type Page } from '@playwright/test';
import { AINA, newEventAsOrganiser } from './helpers';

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

test.describe('adding a bill in another currency', () => {
  const RATE_UNAVAILABLE = "Couldn't look up today's rate. Type the amount in ringgit.";

  /** The Add a bill page of a new event, in a browser with scripts off: the form must work as a plain form. */
  async function withoutScripts(browser: Browser, page: Page): Promise<Page> {
    const eventUrl = await newEventAsOrganiser(page);
    const plain = await (await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() })).newPage();
    await plain.goto(`${eventUrl}/bills/new`);
    return plain;
  }

  test("without JavaScript, saving takes today's rate", async ({ browser, page }) => {
    const plain = await withoutScripts(browser, page);
    await plain.getByLabel('What it was').fill('Berghotel');
    await plain.getByLabel('Currency').selectOption('CHF');
    await plain.getByLabel('Total').fill('54.50');
    await plain.getByRole('button', { name: 'Save bill' }).click();
    await expect(plain.getByRole('heading', { level: 1, name: 'Berghotel' })).toBeVisible();
    await expect(plain.getByText('CHF 54.50 · RM 267.30')).toBeVisible();

    // The next bill in the event starts on the currency of the last one.
    await plain.goBack();
    await plain.goto(plain.url().replace(/\/bills\/[^/]+$/, '/bills/new'));
    await expect(plain.getByLabel('Currency')).toHaveValue('CHF');
  });

  test("the ringgit amount fills in from today's rate", async ({ page }) => {
    await newEventAsOrganiser(page);
    await page.getByRole('link', { name: 'Add a bill' }).click();
    await page.getByLabel('Currency').selectOption({ label: 'CHF · Swiss Franc' });
    await page.getByLabel('Total').fill('54.50');
    await expect(page.getByLabel('In ringgit')).toHaveValue('267.30');
    await expect(page.getByText("Today's rate: 1 CHF = RM 4.9046 (European Central Bank, 4 Dec). Change it to what your bank charged.")).toBeVisible();
    // What was typed wins over a change to the total.
    await page.getByLabel('In ringgit').fill('270.00');
    await page.getByLabel('Total').fill('60.00');
    await expect(page.getByLabel('In ringgit')).toHaveValue('270.00');
    // Another currency starts afresh.
    await page.getByLabel('Currency').selectOption({ label: 'THB · Thai Baht' });
    await expect(page.getByLabel('In ringgit')).toHaveValue('7.80');
    // Ringgit needs no second amount.
    await page.getByLabel('Currency').selectOption({ label: 'MYR · Malaysian Ringgit' });
    await expect(page.getByLabel('In ringgit')).toBeHidden();
  });

  test('without a rate, the form keeps what was typed', async ({ browser, page }) => {
    const plain = await withoutScripts(browser, page);
    await plain.getByLabel('What it was').fill('Fjord lunch');
    await plain.getByLabel('Currency').selectOption('NOK');
    await plain.getByLabel('Total').fill('100');
    await plain.getByRole('button', { name: 'Save bill' }).click();
    await expect(plain.getByText(RATE_UNAVAILABLE)).toBeVisible();
    await expect(plain.getByLabel('What it was')).toHaveValue('Fjord lunch');
    await expect(plain.getByLabel('Total')).toHaveValue('100');
    await expect(plain.getByLabel('Currency')).toHaveValue('NOK');

    await plain.getByLabel('In ringgit').fill('45.00');
    await plain.getByRole('button', { name: 'Save bill' }).click();
    await expect(plain.getByRole('heading', { level: 1, name: 'Fjord lunch' })).toBeVisible();
    await expect(plain.getByText('NOK 100.00 · RM 45.00')).toBeVisible();
  });
});
