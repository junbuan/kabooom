import { test, expect } from '@playwright/test';

test('the site answers', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle(/Kabooom/);
});
