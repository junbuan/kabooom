import { test, expect } from '@playwright/test';
import { expectAccessible, newEventAsOrganiser } from './helpers';

/** Search: events and bills whose words match, among those a person can open. */

test('a search from the Events page finds an event by its place, and a bill by what it was for', async ({ page }) => {
  await newEventAsOrganiser(page, 'Aina');
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await page.getByLabel('What it was').fill('Durian dessert');
  await page.getByLabel('Total').fill('45.00');
  await page.getByLabel('Equally').check();
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Durian dessert' })).toBeVisible();

  // The box on Events has no button of its own: Enter searches.
  await page.goto('/events');
  await page.getByRole('searchbox', { name: 'Search your events and bills' }).fill('haidilao');
  await page.getByRole('searchbox', { name: 'Search your events and bills' }).press('Enter');
  await expect(page).toHaveURL(/\/search\?q=haidilao$/);
  const events = page.getByRole('region', { name: 'Events' });
  await expect(events.getByRole('link', { name: /Steamboat Night/ })).toContainText('Haidilao SS15');
  await expect(page.getByRole('region', { name: 'Bills' })).toHaveCount(0);
  await expectAccessible(page);

  await page.getByRole('searchbox').fill('DURIAN');
  await page.getByRole('button', { name: 'Search' }).click();
  const bills = page.getByRole('region', { name: 'Bills' });
  await expect(bills.getByRole('link', { name: /Durian dessert · RM 45\.00 · paid by Aina/ })).toBeVisible();
  await bills.getByRole('link', { name: /Durian dessert/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Durian dessert' })).toBeVisible();
});

test('it says when nothing matches, and asks for two letters at least', async ({ page }) => {
  await newEventAsOrganiser(page, 'Aina');
  await page.goto('/search?q=zzzxqj');
  await expect(page.getByText('Nothing matches “zzzxqj”.')).toBeVisible();
  await page.goto('/search?q=a');
  await expect(page.getByText('Type at least 2 letters.')).toBeVisible();
  await page.goto('/search');
  await expect(page.getByRole('heading', { level: 1, name: 'Search' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Events' })).toHaveAttribute('aria-current', 'page');
});

test('a person who is not signed in is sent to sign in, and a stranger sees nothing of an event', async ({ browser }) => {
  const outsider = await (await browser.newContext()).newPage();
  await outsider.goto('/search?q=steamboat');
  await expect(outsider).toHaveURL(/\/signin/);
  const aina = await (await browser.newContext()).newPage();
  await newEventAsOrganiser(aina, 'Aina');
  const stranger = await (await browser.newContext()).newPage();
  const { signIn, uniqueEmail } = await import('./helpers');
  await signIn(stranger, uniqueEmail('stranger'), 'Sam');
  await stranger.goto('/search?q=Haidilao SS15');
  // Other tests' events share the database, but none of them are Sam's.
  await expect(stranger.getByRole('region', { name: 'Events' })).toHaveCount(0);
  await expect(stranger.getByText('Nothing matches “Haidilao SS15”.')).toBeVisible();
});
