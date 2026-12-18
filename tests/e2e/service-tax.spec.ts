import { test, expect, type Page } from '@playwright/test';
import { expectAccessible, joinedFriend, newEventAsOrganiser } from './helpers';

/** The receipt's service charge and tax: read off the photo or typed, kept with the bill, and said to everyone as how their share comes about. */

/** Answers the scan route with `answer`, as the receipt reader would. */
async function scanning(page: Page, answer: unknown): Promise<void> {
  await page.route('**/api/receipts/scan', route => route.fulfill({ json: answer }));
}

const openExtras = (page: Page) => page.locator('summary', { hasText: 'Service charge and tax' }).click();

test('a receipt that lists a service charge and tax fills their boxes, and the bill says what it includes', async ({ page }) => {
  await scanning(page, { total: '275.50', currency: 'MYR', merchant: 'Haidilao SS15', service: '23.85', tax: '13.15' });
  await newEventAsOrganiser(page);
  await page.getByRole('link', { name: 'Add a bill' }).click();
  // Tucked away until there is something in it.
  await expect(page.getByLabel('Service charge')).toBeHidden();
  await page.getByLabel('Receipt photo').setInputFiles('tests/fixtures/receipt.jpg');
  await expect(page.getByRole('status')).toHaveText('Read RM 275.50 at Haidilao SS15, with RM 23.85 service charge and RM 13.15 tax. Check it before saving.');
  await expect(page.getByLabel('Service charge')).toBeVisible();
  await expect(page.getByLabel('Service charge')).toHaveValue('23.85');
  await expect(page.getByLabel('Tax', { exact: true })).toHaveValue('13.15');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Haidilao SS15' })).toBeVisible();
  await expect(page.getByText('Includes RM 23.85 service charge and RM 13.15 tax')).toBeVisible();

  // Before anyone has entered a meal: leave the service charge and tax out, they are added. Then about what a meal comes to.
  await expect(page.getByText('As printed on the receipt, without the service charge and tax: Kabooom adds your share of them.')).toBeVisible();
  await page.getByLabel('Your meal').fill('100.00');
  await page.getByRole('button', { name: 'Save' }).first().click();
  await expect(page.getByText('With your share of the service charge and tax, about RM 115.51.')).toBeVisible();
  await expectAccessible(page);
});

test('a later photo takes back what an earlier one filled, and leaves what was typed', async ({ page }) => {
  await scanning(page, { total: '275.50', currency: 'MYR', merchant: 'Haidilao SS15', service: '23.85', tax: '13.15' });
  await newEventAsOrganiser(page);
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await page.getByLabel('Receipt photo').setInputFiles('tests/fixtures/receipt.jpg');
  await expect(page.getByLabel('Service charge')).toHaveValue('23.85');
  // A photo that lists neither takes back what the first one put there.
  await page.unroute('**/api/receipts/scan');
  await scanning(page, { total: '275.50', currency: 'MYR', merchant: 'Haidilao SS15' });
  await page.getByLabel('Receipt photo').setInputFiles('tests/fixtures/receipt.jpg');
  await expect(page.getByRole('status')).toHaveText('Read RM 275.50 at Haidilao SS15. Check it before saving.');
  await expect(page.getByLabel('Service charge')).toHaveValue('');
  await expect(page.getByLabel('Tax', { exact: true })).toHaveValue('');
  // What the person typed is theirs, whatever a photo says.
  await page.getByLabel('Service charge').fill('20.00');
  await page.unroute('**/api/receipts/scan');
  await scanning(page, { total: '275.50', currency: 'MYR', merchant: 'Haidilao SS15', service: '23.85', tax: '13.15' });
  await page.getByLabel('Receipt photo').setInputFiles('tests/fixtures/receipt.jpg');
  await expect(page.getByLabel('Service charge')).toHaveValue('20.00');
  await expect(page.getByLabel('Tax', { exact: true })).toHaveValue('13.15');
});

test('a bill with a service charge and tax says how each share comes about, and the shares are as ever', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const fariq = await joinedFriend(browser, host, eventUrl, 'Fariq');
  await host.goto(eventUrl);
  await host.getByRole('link', { name: 'Add a bill' }).click();
  await host.getByLabel('What it was').fill('Haidilao SS15');
  await host.getByLabel('Total').fill('116.60');
  await openExtras(host);
  await host.getByLabel('Service charge').fill('10.00');
  await host.getByLabel('Tax', { exact: true }).fill('6.60');
  await host.getByRole('button', { name: 'Save bill' }).click();
  await expect(host.getByText('Includes RM 10.00 service charge and RM 6.60 tax')).toBeVisible();
  const billUrl = host.url();

  // Aina ate RM 70.00 and Fariq RM 30.00, as printed on the receipt.
  await host.getByLabel('Your meal').fill('70.00');
  await host.getByRole('button', { name: 'Save' }).first().click();
  await expect(host.getByText('With your share of the service charge and tax, about RM 81.62.')).toBeVisible();
  await fariq.goto(billUrl);
  await fariq.getByLabel('Your meal').fill('30.00');
  await fariq.getByRole('button', { name: 'Save' }).first().click();
  await expect(fariq.getByText('With your share of the service charge and tax, about RM 34.98.')).toBeVisible();
  await host.goto(billUrl);
  await host.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(host.getByRole('row', { name: /Fariq/ })).toContainText('Approved');
  await host.getByRole('button', { name: 'Close bill' }).click();
  await expect(host.getByRole('heading', { name: 'Everyone' })).toBeVisible();

  // Fariq: his share, and how it comes about.
  await fariq.goto(billUrl);
  await expect(fariq.getByText('Your share RM 34.98')).toBeVisible();
  await expect(fariq.getByText('(meal RM 30.00 + service charge RM 3.00 + tax RM 1.98)')).toBeVisible();
  await expectAccessible(fariq);

  // Aina: everyone's, each under their name, adding up to the bill.
  await expect(host.getByText('Includes RM 10.00 service charge and RM 6.60 tax')).toBeVisible();
  const everyone = host.getByRole('region', { name: 'Everyone' });
  await expect(everyone.locator('li', { hasText: /^Aina/ })).toContainText('RM 81.62');
  await expect(everyone.locator('li', { hasText: /^Aina/ })).toContainText('meal RM 70.00 + service charge RM 7.00 + tax RM 4.62');
  await expect(everyone.locator('li', { hasText: /^Fariq/ })).toContainText('RM 34.98');
  await expect(everyone.locator('li', { hasText: /^Fariq/ })).toContainText('meal RM 30.00 + service charge RM 3.00 + tax RM 1.98');
  await expectAccessible(host);
});

test('the service charge and tax can be changed on the bill, and a total below them is refused beside the box', async ({ page }) => {
  await newEventAsOrganiser(page);
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await page.getByLabel('What it was').fill('Haidilao SS15');
  await page.getByLabel('Total').fill('116.60');
  await openExtras(page);
  await page.getByLabel('Service charge').fill('10.00');
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByText('Includes RM 10.00 service charge')).toBeVisible();

  await page.getByLabel('More actions').click();
  await page.getByRole('link', { name: 'Edit', exact: true }).click();
  // Open, because there is something in it.
  await expect(page.getByLabel('Service charge')).toHaveValue('10.00');
  await page.getByLabel('Tax', { exact: true }).fill('200.00');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('The service charge and tax come to RM 210.00, more than the total.')).toBeVisible();
  await expect(page.getByLabel('Tax', { exact: true })).toHaveValue('200.00');
  await expectAccessible(page);
  await page.getByLabel('Tax', { exact: true }).fill('6.60');
  await page.getByLabel('Service charge').fill('');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Includes RM 6.60 tax')).toBeVisible();
  await expect(page.getByText(/^Includes .*service charge/)).toHaveCount(0);
});

test('a bill with neither says how it did before, and tells people to leave them out of their meal', async ({ page }) => {
  await newEventAsOrganiser(page);
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await page.getByLabel('What it was').fill('Boba run');
  await page.getByLabel('Total').fill('40.00');
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByText(/^Includes /)).toHaveCount(0);
  await expect(page.getByText('As printed on the receipt, without any service charge or tax: they are shared out in proportion when the bill closes.')).toBeVisible();
  await page.getByLabel('Your meal').fill('20.00');
  await page.getByRole('button', { name: 'Save' }).first().click();
  await expect(page.getByText(/With your share of the service charge and tax/)).toHaveCount(0);
});
