import { test, expect, type Page } from '@playwright/test';
import { expectAccessible, joinedFriend, newEventAsOrganiser } from './helpers';

/** "Settle with Aina": one tap each side across the bills between two people, on the event's Bills page. */

/** Adds an equally split bill on the event the page is on, and closes it: everyone going owes the payer their share. */
async function closedEqualBill(page: Page, eventUrl: string, title: string, total: string): Promise<void> {
  await page.goto(eventUrl);
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await page.getByLabel('What it was').fill(title);
  await page.getByLabel('Total').fill(total);
  await page.getByLabel('Equally').check();
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await page.getByRole('button', { name: 'Close bill' }).click();
  await expect(page.getByRole('button', { name: 'Reopen bill' })).toBeVisible();
}

const owes = (page: Page) => page.getByRole('region', { name: 'Who still owes' });

test('the one who owes settles three bills with one tap, and the payer confirms them with one', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
  // Three bills of RM 30.00, two going: RM 15.00 each way, so Fariq owes Aina RM 45.00 across three bills.
  for (const [title, total] of [['Lunch', '30.00'], ['Dinner', '30.00'], ['Supper', '30.00']]) await closedEqualBill(aina, eventUrl, title, total);

  await fariq.goto(`${eventUrl}/bills`);
  await expect(owes(fariq)).toContainText('You owe Aina RM 45.00');
  const settle = owes(fariq).locator('.settle-offer');
  await expect(settle).toHaveCount(1);
  await settle.getByText('Settle with Aina: RM 45.00 across 3 bills', { exact: true }).click();
  await expect(settle).toContainText("Tell Aina you've paid RM 45.00 across 3 bills? Aina is asked to confirm that it arrived.");
  await expectAccessible(fariq);
  await settle.getByRole('button', { name: "Yes, I've paid" }).click();
  await expect(fariq.getByRole('status').filter({ hasText: 'Done: RM 45.00 across 3 bills marked as paid.' })).toBeVisible();
  // Nothing is paid until Aina says it arrived: it is still owed, and now waiting on her.
  await expect(owes(fariq)).toContainText('3 marked as paid, waiting to be confirmed');
  await expect(owes(fariq).locator('.settle-offer')).toHaveCount(0);

  // Aina sees it, and one tap confirms all three.
  await aina.goto(`${eventUrl}/bills`);
  await expect(owes(aina)).toContainText('Fariq owes you RM 45.00');
  const gotIt = owes(aina).locator('.settle-offer');
  await gotIt.getByText("Got it: Fariq's RM 45.00 across 3 bills", { exact: true }).click();
  await expectAccessible(aina);
  await gotIt.getByRole('button', { name: 'Yes, it arrived' }).click();
  await expect(aina.getByRole('status').filter({ hasText: 'Confirmed: RM 45.00 across 3 bills.' })).toBeVisible();
  await expect(aina.getByText('Nobody owes anything.')).toBeVisible();
  // And every bill is settled for Fariq too.
  await fariq.goto(`${eventUrl}/bills`);
  await expect(fariq.getByText('Nobody owes anything.')).toBeVisible();
});

test('the payer can mark what was paid in cash across several bills as paid', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  await joinedFriend(browser, aina, eventUrl, 'Fariq');
  await closedEqualBill(aina, eventUrl, 'Lunch', '30.00');
  await closedEqualBill(aina, eventUrl, 'Dinner', '50.00');
  await aina.goto(`${eventUrl}/bills`);
  const offer = owes(aina).locator('.settle-offer');
  await offer.getByText("Mark Fariq's RM 40.00 across 2 bills as paid", { exact: true }).click();
  await expect(offer).toContainText("They haven't said they paid it in Kabooom.");
  await offer.getByRole('button', { name: 'Yes, mark them paid' }).click();
  await expect(aina.getByRole('status').filter({ hasText: 'Marked as paid: RM 40.00 across 2 bills.' })).toBeVisible();
  await expect(aina.getByText('Nobody owes anything.')).toBeVisible();
});

test('one bill has no "Settle with": the bill itself has its button', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
  await closedEqualBill(aina, eventUrl, 'Lunch', '30.00');
  await fariq.goto(`${eventUrl}/bills`);
  await expect(owes(fariq)).toContainText('You owe Aina RM 15.00');
  await expect(owes(fariq).locator('.settle-offer')).toHaveCount(0);
  await aina.goto(`${eventUrl}/bills`);
  await expect(owes(aina).locator('.settle-offer')).toHaveCount(0);
});

test.describe('without JavaScript', () => {
  test('it works as plain folds and forms', async ({ browser }) => {
    const aina = await (await browser.newContext()).newPage();
    const eventUrl = await newEventAsOrganiser(aina, 'Aina');
    const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
    await closedEqualBill(aina, eventUrl, 'Lunch', '30.00');
    await closedEqualBill(aina, eventUrl, 'Dinner', '30.00');
    const plain = await (await browser.newContext({ javaScriptEnabled: false, storageState: await fariq.context().storageState() })).newPage();
    await plain.goto(`${eventUrl}/bills`);
    const settle = owes(plain).locator('.settle-offer');
    await settle.getByText('Settle with Aina: RM 30.00 across 2 bills', { exact: true }).click();
    await settle.getByRole('button', { name: "Yes, I've paid" }).click();
    await expect(plain.getByRole('status').filter({ hasText: 'Done: RM 30.00 across 2 bills marked as paid.' })).toBeVisible();
  });
});
