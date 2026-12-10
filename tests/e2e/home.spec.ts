import { test, expect } from '@playwright/test';
import { expectAccessible, newEventAsOrganiser, signIn, uniqueEmail } from './helpers';

test('a new account is invited to create an event', async ({ page }) => {
  await signIn(page, uniqueEmail('new'), 'Mei');
  await expect(page.getByRole('heading', { level: 1, name: 'Hi, Mei' })).toBeVisible();
  await expect(page.getByText('Nothing planned yet.')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('link', { name: 'Create an event' }).click();
  await expect(page).toHaveURL('/events/new');
});

// Starting an outing is what Home is for: it was Events, then New event, unless the account had nothing at all.
test('Home has a New event button once there are events, not only before', async ({ page }) => {
  await newEventAsOrganiser(page);
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Coming up' })).toBeVisible();
  await page.getByRole('link', { name: 'New event' }).click();
  await expect(page).toHaveURL('/events/new');
});

test('Home shows what is coming up and the bills to sort out', async ({ page }) => {
  const eventUrl = await newEventAsOrganiser(page);
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Coming up' }).getByRole('link', { name: /Steamboat Night/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Bills to sort out' })).toHaveCount(0);
  await page.goto(eventUrl);
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await page.getByLabel('What it was').fill('Haidilao SS15');
  await page.getByLabel('Total').fill('275.50');
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Haidilao SS15' })).toBeVisible();
  await page.goto('/');
  const bills = page.getByRole('region', { name: 'Bills to sort out' });
  await expect(bills.getByRole('link', { name: /Haidilao SS15 · RM 275.50 · paid by Aina/ })).toBeVisible();
  await expect(bills).toContainText('Steamboat Night');
  await expect(bills).toContainText('Open · Waiting for meals');
  // The bill is open, so nobody owes anything yet: no totals line.
  await expect(bills).not.toContainText('You owe');
  await expect(bills).not.toContainText('Owed to you');
  await expectAccessible(page);
});
