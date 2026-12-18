import { test, expect, type Page } from '@playwright/test';
import { AINA, expectAccessible } from './helpers';

/** "Add to home screen": offered where the browser can install Kabooom, never forced. */

test.use({ storageState: AINA });

/** The event a browser sends when it can install the page. */
async function browserOffers(page: Page) {
  await page.evaluate(() => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: async () => { (window as unknown as { asked: boolean }).asked = true; },
      userChoice: Promise.resolve({ outcome: 'accepted' }),
    });
    window.dispatchEvent(event);
  });
}

test('Home offers it once the browser does, and "Not now" keeps it away', async ({ page }) => {
  await page.goto('/');
  const card = page.getByRole('region', { name: 'Keep Kabooom on your home screen' });
  // Nothing to offer until the browser says it can.
  await expect(card).toBeHidden();
  await browserOffers(page);
  await expect(card).toBeVisible();
  await expect(card.getByRole('button', { name: 'Add to home screen' })).toBeVisible();
  await expectAccessible(page);
  await card.getByRole('button', { name: 'Not now' }).click();
  await expect(card).toBeHidden();
  await page.reload();
  await browserOffers(page);
  await expect(card).toBeHidden();
});

test('the Account page always says how, and asks the browser when tapped', async ({ page }) => {
  await page.goto('/account');
  const card = page.getByRole('region', { name: 'Keep Kabooom on your home screen' });
  await expect(card).toBeHidden();
  await browserOffers(page);
  await expect(card).toBeVisible();
  // No "Not now" here: it is the place to come back to.
  await expect(card.getByRole('button', { name: 'Not now' })).toHaveCount(0);
  await expectAccessible(page);
  await card.getByRole('button', { name: 'Add to home screen' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { asked?: boolean }).asked)).toBe(true);
  // Installed: the card goes.
  await expect(card).toBeHidden();
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('there is nothing to offer, and nothing in the way', async ({ page }) => {
    await page.goto('/account');
    await expect(page.getByRole('region', { name: 'Keep Kabooom on your home screen' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'Edit profile' })).toBeVisible();
  });
});
