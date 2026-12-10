import { test, expect } from '@playwright/test';
import { daysAhead, expectAccessible, signIn, uniqueEmail } from './helpers';

/** A trip over several days: a heading for each day in the plan, one tap. */

test('a trip over three days offers a heading for each, typed into the plan', async ({ page }) => {
  await signIn(page, uniqueEmail('host'), 'Aina');
  await page.goto('/events/new');
  const add = page.getByRole('button', { name: 'Add a heading for each day' });
  await page.getByLabel('Title').fill('Langkawi trip');
  await page.getByLabel('Place').fill('Langkawi');
  await page.getByLabel('Plan').fill('Meet at the jetty.');
  // Nothing to offer for one day.
  await page.getByLabel('Start date').fill(daysAhead(70));
  await expect(add).toBeHidden();
  await page.getByLabel('End date').fill(daysAhead(72));
  await expect(add).toBeVisible();
  await expectAccessible(page);
  await add.click();
  const plan = await page.getByLabel('Plan').inputValue();
  expect(plan).toMatch(/^Meet at the jetty\.\n\nDay 1 · \w{3}, \d{1,2} \w{3}\n\nDay 2 · \w{3}, \d{1,2} \w{3}\n\nDay 3 · \w{3}, \d{1,2} \w{3}\n$/);
  // Once there, it is not offered again, and the plan is the person's to write under.
  await expect(add).toBeHidden();
  await page.getByLabel('Plan').press('End');
  await page.getByRole('button', { name: 'Create event' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Langkawi trip' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Plan' })).toContainText('Day 2 ·');
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('there is no button, and the plan is typed by hand as before', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: true });
    const signedIn = await context.newPage();
    await signIn(signedIn, uniqueEmail('host'), 'Aina');
    const plain = await (await browser.newContext({ javaScriptEnabled: false, storageState: await context.storageState() })).newPage();
    await plain.goto('/events/new');
    await expect(plain.getByRole('button', { name: 'Add a heading for each day' })).toBeHidden();
    await expect(plain.getByLabel('Plan')).toBeVisible();
  });
});
