import { test, expect, type Page } from '@playwright/test';
import { expectAccessible, joinedFriend, newEventAsOrganiser } from './helpers';

/** The bill page where people stall (review #7): plainer words, the next step kept in view, Edit and Delete tucked away, and how the last bill was split. */

const nextStep = (page: Page) => page.getByRole('region', { name: 'Next step' });

async function newBill(page: Page, eventUrl: string, total = '116.60', description = 'Haidilao SS15'): Promise<string> {
  await page.goto(eventUrl);
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await page.getByLabel('What it was').fill(description);
  await page.getByLabel('Total').fill(total);
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: description })).toBeVisible();
  return page.url();
}

test('what nobody has claimed yet is said in plain words', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  await newBill(host, eventUrl);
  await expect(host.locator('.pool-line', { hasText: 'Not yet claimed' })).toContainText('RM 116.60');
  await expect(host.getByText('Left in the pool')).toHaveCount(0);
  await expect(host.getByRole('link', { name: 'How splitting works' })).toHaveAttribute('href', '/help#splitting');
});

test('the payer is told what to do next, at the top, from waiting meals to closing', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const fariq = await joinedFriend(browser, host, eventUrl, 'Fariq');
  const mei = await joinedFriend(browser, host, eventUrl, 'Mei');
  const billUrl = await newBill(host, eventUrl);
  await expect(nextStep(host)).toContainText('Waiting for 3 people to enter their meals');

  await fariq.goto(billUrl);
  await fariq.getByLabel('Your meal').fill('30.00');
  await fariq.getByRole('button', { name: 'Save' }).first().click();
  await expect(fariq.getByText('Waiting for approval', { exact: true })).toBeVisible();
  await host.reload();
  await expect(nextStep(host)).toContainText('1 meal waiting for you');
  // One meal: a way to it, not another Approve button beside its own.
  await expect(nextStep(host).getByRole('link', { name: 'Review it' })).toHaveAttribute('href', '#people');

  await mei.goto(billUrl);
  await mei.getByLabel('Your meal').fill('20.00');
  await mei.getByRole('button', { name: 'Save' }).first().click();
  await expect(mei.getByText('Waiting for approval', { exact: true })).toBeVisible();
  await host.reload();
  await expect(nextStep(host)).toContainText('2 meals waiting for you');
  await expectAccessible(host);
  // It follows the page down.
  await host.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(nextStep(host)).toBeInViewport();
  await nextStep(host).getByRole('button', { name: 'Approve all waiting (2)' }).click();
  await expect(host.getByRole('row', { name: /Fariq/ })).toContainText('Approved');
  // Only the payer's own meal is left.
  await expect(nextStep(host)).toContainText('Waiting for 1 person to enter their meal');
  await host.getByLabel('Your meal').fill('50.00');
  await host.getByRole('button', { name: 'Save' }).first().click();
  await expect(nextStep(host)).toContainText('Ready to close');
  await nextStep(host).getByRole('link', { name: 'Go to Close bill' }).click();
  await expect(host).toHaveURL(/#close-bill$/);
  await host.getByRole('button', { name: 'Close bill' }).click();
  // Closed: nothing left to approve or close.
  await expect(host.getByRole('heading', { name: 'Everyone' })).toBeVisible();
  await expect(nextStep(host)).toHaveCount(0);
});

test('a friend who only enters their meal has no next-step bar', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const fariq = await joinedFriend(browser, host, eventUrl, 'Fariq');
  const billUrl = await newBill(host, eventUrl);
  await fariq.goto(billUrl);
  await expect(fariq.getByLabel('Your meal')).toBeVisible();
  await expect(nextStep(fariq)).toHaveCount(0);
});

test('Edit and Delete are under one button, and Delete still asks', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  await newBill(host, eventUrl);
  await expect(host.getByRole('link', { name: 'Edit', exact: true })).toBeHidden();
  await host.getByLabel('More actions').click();
  await expect(host.getByRole('link', { name: 'Edit', exact: true })).toBeVisible();
  await host.getByText('Delete', { exact: true }).click();
  await expect(host.getByText('Delete this bill?')).toBeVisible();
  await expectAccessible(host);
  await host.getByRole('button', { name: 'Delete bill' }).click();
  await expect(host.getByRole('heading', { level: 1, name: 'Steamboat Night' })).toBeVisible();
});

test('a new bill starts as the last one was split, as well as in its currency', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  // Nothing yet: by what each person ate.
  await host.getByRole('link', { name: 'Add a bill' }).click();
  await expect(host.getByLabel('By what each person ate')).toBeChecked();
  await host.getByLabel('What it was').fill('Boba run');
  await host.getByLabel('Total').fill('20.00');
  await host.getByLabel('Equally').check();
  await host.getByRole('button', { name: 'Save bill' }).click();
  await expect(host.getByRole('heading', { level: 1, name: 'Boba run' })).toBeVisible();

  await host.goto(`${eventUrl}/bills/new`);
  await expect(host.getByLabel('Equally')).toBeChecked();
  // Changing it for this bill is still one tap, and the next bill follows that.
  await host.getByLabel('By what each person ate').check();
  await host.getByLabel('What it was').fill('Dinner');
  await host.getByLabel('Total').fill('80.00');
  await host.getByRole('button', { name: 'Save bill' }).click();
  await expect(host.getByRole('heading', { level: 1, name: 'Dinner' })).toBeVisible();
  await host.goto(`${eventUrl}/bills/new`);
  await expect(host.getByLabel('By what each person ate')).toBeChecked();
});
