import { test, expect, type Browser, type Page } from '@playwright/test';
import { AINA, expectAccessible, joinedFriend, newEventAsOrganiser } from './helpers';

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
    // Review F2: it says so, where the person will see it, instead of quietly carrying the currency over.
    await expect(plain.getByText('Currency is CHF, the same as the last bill in this event.')).toBeVisible();
    await expect(plain.getByRole('link', { name: 'Change' })).toHaveAttribute('href', '#field-currency');
  });

  test('the carried-over currency notice goes away when another currency is chosen', async ({ page }) => {
    await newEventAsOrganiser(page);
    await page.getByRole('link', { name: 'Add a bill' }).click();
    // A new event has no earlier bill, so there is nothing carried over.
    await expect(page.getByText(/the same as the last bill/)).toHaveCount(0);
    await page.getByLabel('What it was').fill('Berghotel');
    await page.getByLabel('Currency').selectOption('CHF');
    await page.getByLabel('Total').fill('54.50');
    await page.getByRole('button', { name: 'Save bill' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Berghotel' })).toBeVisible();
    await page.goto(page.url().replace(/\/bills\/[^/]+$/, '/bills/new'));
    const notice = page.getByText('Currency is CHF, the same as the last bill in this event.');
    await expect(notice).toBeVisible();
    await page.getByLabel('Currency').selectOption('THB');
    await expect(notice).toBeHidden();
    await page.getByLabel('Currency').selectOption('CHF');
    await expect(notice).toBeVisible();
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

  test('without JavaScript, a total that comes to too much or too little ringgit is refused beside the total', async ({ browser, page }) => {
    const plain = await withoutScripts(browser, page);
    await plain.getByLabel('What it was').fill('Chalet');
    await plain.getByLabel('Currency').selectOption('CHF');
    await plain.getByLabel('Total').fill('25000.00');
    await plain.getByRole('button', { name: 'Save bill' }).click();
    await expect(plain.locator('#field-total-error')).toHaveText('That total is more than RM 99,999.99 in ringgit.');
    await expect(plain.getByLabel('Total')).toHaveValue('25000.00');

    // A rate is there, but a hundredth of a baht is under a sen: that is not "no rate".
    await plain.getByLabel('Currency').selectOption('THB');
    await plain.getByLabel('Total').fill('0.01');
    await plain.getByRole('button', { name: 'Save bill' }).click();
    await expect(plain.locator('#field-total-error')).toHaveText('That total is too small to turn into ringgit. Type the amount in ringgit.');
    await expect(plain.getByText(RATE_UNAVAILABLE)).toBeHidden();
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

const todo = (page: Page) => page.getByRole('region', { name: 'To do' });
const log = (page: Page) => page.getByRole('region', { name: 'Recent' });

/** Aina organises Steamboat Night and Fariq has joined. Leaves Aina on the event. */
async function steamboat(browser: Browser): Promise<{ aina: Page; fariq: Page; eventUrl: string }> {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina);
  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
  return { aina, fariq, eventUrl };
}

/** Adds "Berghotel", CHF 54.50, with the live rate filling in RM 267.30. Leaves the page on the new bill. */
async function addBerghotel(aina: Page, eventUrl: string): Promise<string> {
  await aina.goto(eventUrl);
  await aina.getByRole('link', { name: 'Add a bill' }).click();
  await aina.getByLabel('What it was').fill('Berghotel');
  await aina.getByLabel('Currency').selectOption('CHF');
  await aina.getByLabel('Total').fill('54.50');
  await expect(aina.getByLabel('In ringgit')).toHaveValue('267.30');
  await aina.getByRole('button', { name: 'Save bill' }).click();
  await expect(aina.getByRole('heading', { level: 1, name: 'Berghotel' })).toBeVisible();
  return aina.url();
}

test.describe('a bill in francs', () => {
  test('from adding to paid', async ({ browser }) => {
    const { aina, fariq, eventUrl } = await steamboat(browser);
    const billUrl = await addBerghotel(aina, eventUrl);
    await expect(aina.getByText('CHF 54.50 · RM 267.30')).toBeVisible();
    await expect(aina.getByText('1 CHF = RM 4.9046')).toBeVisible();
    await aina.goto(eventUrl);
    await expect(aina.getByText('Berghotel · CHF 54.50 (RM 267.30) · paid by Aina')).toBeVisible();

    // Fariq enters his meal in francs, and it waits.
    await fariq.goto(billUrl);
    await fariq.getByLabel('Your meal (CHF)').fill('20.00');
    await fariq.getByRole('button', { name: 'Save' }).first().click();
    await expect(fariq.locator('.your-status')).toHaveText('Waiting for approval');
    await expect(fariq.locator('.pool-line', { hasText: 'Waiting for approval' })).toContainText('CHF 20.00');

    // Aina approves it from Notifications, then enters her own and closes.
    await aina.goto('/notifications');
    await expect(todo(aina)).toContainText('Fariq entered CHF 20.00 on Berghotel');
    await todo(aina).getByRole('button', { name: 'Approve' }).click();
    await expect(todo(aina)).not.toContainText('Fariq entered CHF 20.00');
    await aina.goto('/notifications?mine=1');
    await expect(log(aina)).toContainText("You approved Fariq's meal on Berghotel: CHF 20.00.");
    await aina.goto(billUrl);
    await expect(aina.locator('.pool-line', { hasText: 'Not yet claimed' })).toContainText('CHF 34.50');
    await aina.getByLabel('Your meal (CHF)').fill('34.50');
    await aina.getByRole('button', { name: 'Save' }).first().click();
    await aina.getByRole('button', { name: 'Close bill' }).click();
    await expect(aina.getByText('Fariq RM 98.09')).toBeVisible();

    // The shares are in ringgit, whatever the meals were in.
    await fariq.goto(billUrl);
    await expect(fariq.getByText('Your share RM 98.09')).toBeVisible();
    await expect(fariq.getByText('from your meal of CHF 20.00')).toBeVisible();
    await expectAccessible(fariq);
    await fariq.goto('/notifications');
    await expect(todo(fariq)).toContainText('You owe Aina RM 98.09 for Berghotel (Steamboat Night)');
    await fariq.goto('/notifications?mine=1');
    await expect(log(fariq)).toContainText('You entered CHF 20.00 for your meal on Berghotel.');
    await fariq.goto('/');
    await expect(fariq.getByRole('region', { name: 'Bills to sort out' })).toContainText('You owe RM 98.09');

    // Paying works as for any bill.
    await fariq.goto(billUrl);
    await fariq.getByRole('button', { name: "I've paid" }).click();
    await expect(fariq.getByText('Waiting for Aina to confirm')).toBeVisible();
    await aina.goto(billUrl);
    await aina.getByRole('button', { name: 'Got it' }).click();
    await expect(aina.getByText("Fariq says they've paid")).toHaveCount(0);
    await fariq.reload();
    await expect(fariq.getByText('Paid', { exact: true })).toBeVisible();
    await aina.goto('/notifications?mine=1');
    await expect(log(aina)).toContainText('You added Berghotel (CHF 54.50 · RM 267.30) to Steamboat Night.');
    await expectAccessible(aina);
  });

  test('editing the total scales the ringgit amount', async ({ browser }) => {
    const { aina, eventUrl } = await steamboat(browser);
    await addBerghotel(aina, eventUrl);
    await aina.getByLabel('More actions').click();
    await aina.getByRole('link', { name: 'Edit' }).click();
    // The currency can't change: it is shown, not chosen.
    await expect(aina.getByLabel('Currency')).toHaveCount(0);
    await expect(aina.getByText('CHF · Swiss Franc')).toBeVisible();
    await expect(aina.getByLabel('In ringgit')).toHaveValue('267.30');
    await expect(aina.getByText("This bill's rate: 1 CHF = RM 4.9046. Left as it is, the amount follows the total.")).toBeVisible();
    await aina.getByLabel('Total').fill('60.00');
    await aina.getByRole('button', { name: 'Save changes' }).click();
    await expect(aina.getByText('CHF 60.00 · RM 294.28')).toBeVisible();
  });

  test('a ringgit bill looks as before', async ({ page }) => {
    const eventUrl = await newEventAsOrganiser(page);
    await page.getByRole('link', { name: 'Add a bill' }).click();
    await page.getByLabel('What it was').fill('Haidilao SS15');
    await page.getByLabel('Total').fill('275.50');
    await expect(page.getByLabel('In ringgit')).toBeHidden();
    await page.getByRole('button', { name: 'Save bill' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Haidilao SS15' })).toBeVisible();
    await expect(page.locator('.bill-total')).toHaveText('RM 275.50');
    await expect(page.locator('.rate-line')).toHaveCount(0);
    await expect(page.getByLabel('Your meal', { exact: true })).toBeVisible();
    expect(eventUrl).toMatch(/\/events\//);
  });
});

test.describe('receipts in other currencies', () => {
  /** Answers the scan route with `answer`, as the receipt reader would. */
  async function scanning(page: Page, answer: unknown): Promise<void> {
    await page.route('**/api/receipts/scan', route => route.fulfill({ json: answer }));
  }

  test('a receipt in francs fills the total, the currency and the ringgit amount', async ({ page }) => {
    await scanning(page, { total: '54.50', currency: 'CHF', merchant: 'Berghotel' });
    await newEventAsOrganiser(page);
    await page.getByRole('link', { name: 'Add a bill' }).click();
    await page.getByLabel('Receipt photo').setInputFiles('tests/fixtures/receipt.jpg');
    await expect(page.getByRole('status')).toHaveText('Read CHF 54.50 at Berghotel. Check it before saving.');
    await expect(page.getByLabel('Currency')).toHaveValue('CHF');
    await expect(page.getByLabel('Total')).toHaveValue('54.50');
    await expect(page.getByLabel('In ringgit')).toHaveValue('267.30');
    await expect(page.getByLabel('What it was')).toHaveValue('Berghotel');
  });

  test("a receipt in a currency Kabooom can't convert fills nothing and says so", async ({ page }) => {
    await scanning(page, { unsupportedCurrency: 'VND' });
    await newEventAsOrganiser(page);
    await page.getByRole('link', { name: 'Add a bill' }).click();
    await page.getByLabel('Receipt photo').setInputFiles('tests/fixtures/receipt.jpg');
    await expect(page.getByRole('status')).toHaveText("This receipt is in VND, which Kabooom can't convert yet. Type the total in ringgit.");
    await expect(page.getByLabel('Total')).toHaveValue('');
    await expect(page.getByLabel('Currency')).toHaveValue('MYR');
  });
});
