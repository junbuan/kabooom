import { test } from '@playwright/test';
import { expectAccessible } from './helpers';

// After a page change the new content fades in, and half-faded text fails the contrast check.
// The check must look at the page as people see it once it has settled, not mid-fade.
test('the accessibility check waits for the page to finish fading in', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    document.querySelector('main')!.animate([{ opacity: 0.15 }, { opacity: 1 }], { duration: 1500 });
  });
  await expectAccessible(page);
});
