import { test, expect } from '@playwright/test';
import { AINA, expectAccessible } from './helpers';

test.use({ storageState: AINA });

test('an unknown address shows the 404 page', async ({ page }) => {
  const response = await page.goto('/nope');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to Kabooom' }).click();
  await expect(page).toHaveURL('/');
  await expectAccessible(page);
});
