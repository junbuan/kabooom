import { test, expect, type Page } from '@playwright/test';
import { EVENT_DATE, expectAccessible, joinedFriend, newEventAsOrganiser } from './helpers';

/** Review #21: a transfer slip with "I've paid", and what two people owe each other set against each other. */

// A 1×1 picture the browser can read, for a slip.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** Adds an equally split bill on the event the page is on, and closes it: everyone going owes the payer their share. */
async function closedEqualBill(page: Page, eventUrl: string, title: string, total: string): Promise<string> {
  await page.goto(eventUrl);
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await page.getByLabel('What it was').fill(title);
  await page.getByLabel('Total').fill(total);
  await page.getByLabel('Equally').check();
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  const billUrl = page.url();
  await page.getByRole('button', { name: 'Close bill' }).click();
  await expect(page.getByRole('button', { name: 'Reopen bill' })).toBeVisible();
  return billUrl;
}

test('a transfer slip goes with "I\'ve paid", for the payer alone to see, until they answer', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
  const mei = await joinedFriend(browser, aina, eventUrl, 'Mei');
  const billUrl = await closedEqualBill(aina, eventUrl, 'Haidilao SS15', '90.00');

  // Fariq pays by bank transfer and attaches the slip, tucked away until it is wanted.
  await fariq.goto(billUrl);
  await expect(fariq.getByLabel('Photo of the transfer')).toBeHidden();
  await fariq.getByText('Add a transfer slip', { exact: true }).click();
  await expectAccessible(fariq);
  await fariq.getByLabel('Photo of the transfer').setInputFiles({ name: 'slip.png', mimeType: 'image/png', buffer: PNG });
  await fariq.getByRole('button', { name: "I've paid" }).click();
  await expect(fariq.getByText('Waiting for Aina to confirm')).toBeVisible();
  await expect(fariq.getByRole('link', { name: 'Your transfer slip' })).toBeVisible();

  // The payer sees it, opening the picture itself; and the address works for nobody else.
  await aina.goto(billUrl);
  const view = aina.getByRole('link', { name: "View Fariq's transfer slip" });
  await expect(view).toBeVisible();
  const slipAddress = new URL((await view.getAttribute('href'))!, billUrl).href;
  const asPayer = await aina.request.get(slipAddress);
  expect(asPayer.status()).toBe(200);
  // The phone shrinks a photo before sending it, and writes it as a JPEG; whatever it sends is served as the type it shows.
  expect(asPayer.headers()['content-type']).toMatch(/^image\/(jpeg|png)$/);
  expect(asPayer.headers()['x-content-type-options']).toBe('nosniff');
  expect(asPayer.headers()['cache-control']).toContain('no-store');
  expect(asPayer.headers()['content-security-policy']).toContain("default-src 'none'");
  expect((await fariq.request.get(slipAddress)).status()).toBe(200);
  expect((await mei.request.get(slipAddress)).status()).toBe(404);
  const stranger = await (await browser.newContext()).newPage();
  expect((await stranger.request.get(slipAddress, { maxRedirects: 0 })).status()).not.toBe(200);
  await mei.goto(billUrl);
  await expect(mei.getByRole('link', { name: /transfer slip/ })).toHaveCount(0);
  await expectAccessible(aina);

  // "Got it" answers it, and the slip is deleted with the answer.
  const fariqRow = aina.locator('.share-list li', { hasText: 'Fariq' });
  await fariqRow.getByRole('button', { name: 'Got it' }).click();
  // The click returns before the answer is saved and the page swapped in: wait for it to say so.
  await expect(fariqRow.getByText('Paid', { exact: true })).toBeVisible();
  await expect(aina.getByRole('link', { name: "View Fariq's transfer slip" })).toHaveCount(0);
  expect((await aina.request.get(slipAddress)).status()).toBe(404);

  // Paying with no slip is as before.
  await mei.getByRole('button', { name: "I've paid" }).click();
  await expect(mei.getByText('Waiting for Aina to confirm')).toBeVisible();
  await expect(mei.getByRole('link', { name: 'Your transfer slip' })).toHaveCount(0);
});

test('a file that is not a photo is refused beside the slip, and nothing is said to have been paid', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
  const billUrl = await closedEqualBill(aina, eventUrl, 'Boba run', '20.00');
  await fariq.goto(billUrl);
  await fariq.getByText('Add a transfer slip', { exact: true }).click();
  await fariq.getByLabel('Photo of the transfer').setInputFiles({ name: 'slip.png', mimeType: 'image/png', buffer: Buffer.from('<html>not a picture</html>') });
  // The phone tries to shrink it first, and says so when it can't be read.
  await expect(fariq.getByText("That photo can't be used. Try another.")).toBeVisible();
  await fariq.getByRole('button', { name: "I've paid" }).click();
  // Without the slip, the payment is said: the person chose to go on.
  await expect(fariq.getByText('Waiting for Aina to confirm')).toBeVisible();
  await expect(fariq.getByRole('link', { name: 'Your transfer slip' })).toHaveCount(0);
});

/** Makes the page's person organise "Steamboat Night" (or `title`) and returns its address. */
async function organise(page: Page, title: string): Promise<string> {
  await page.goto('/events/new');
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Start date').fill(EVENT_DATE);
  await page.getByLabel('Place').fill('SS15');
  await page.getByRole('button', { name: 'Create event' }).click();
  await page.waitForURL(/\/events\/[A-Za-z0-9]{12}$/);
  return page.url();
}

/** The joiner opens the organiser's invite link and answers Going. */
async function joinThrough(joiner: Page, organiser: Page, eventUrl: string): Promise<void> {
  await organiser.goto(eventUrl);
  const link = await organiser.locator('[data-link-input]').inputValue();
  await joiner.goto(link);
  await joiner.getByRole('button', { name: 'Going' }).click();
  await expect(joiner.getByRole('heading', { level: 3, name: /^Going \(/ })).toBeVisible();
}

test('two people who owe each other on different events see the difference, on Home and nowhere before they both owe', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const first = await newEventAsOrganiser(aina, 'Aina');
  const fariq = await joinedFriend(browser, aina, first, 'Fariq');
  await closedEqualBill(aina, first, 'Steamboat', '100.00');   // Fariq owes Aina RM 50.00

  // Owed one way, nothing is netted.
  await aina.goto('/');
  await expect(aina.getByRole('heading', { level: 2, name: 'Bills to sort out' })).toBeVisible();
  await expect(aina.getByRole('heading', { level: 3, name: 'Netted off' })).toHaveCount(0);

  // Fariq runs an event of his own, which Aina joins, and pays for that one: Aina owes Fariq RM 30.00.
  const second = await organise(fariq, 'Karaoke');
  await joinThrough(aina, fariq, second);
  await closedEqualBill(fariq, second, 'Karaoke room', '60.00');

  await aina.goto('/');
  const netted = aina.locator('.netted');
  await expect(netted.getByRole('heading', { level: 3, name: 'Netted off' })).toBeVisible();
  await expect(netted.getByText('Fariq owes you RM 20.00')).toBeVisible();
  await expect(netted.getByText('RM 50.00 owed to you, less RM 30.00 you owe')).toBeVisible();
  await expect(netted.getByText(/Pay the difference once/)).toBeVisible();
  await expectAccessible(aina);

  // The same pair from his side.
  await fariq.goto('/');
  await expect(fariq.locator('.netted').getByText('You owe Aina RM 20.00')).toBeVisible();
  await expect(fariq.locator('.netted').getByText('RM 50.00 you owe, less RM 30.00 owed to you')).toBeVisible();
});
