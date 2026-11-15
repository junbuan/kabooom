import { test, expect } from '@playwright/test';
import { expectAccessible } from './helpers';

test.describe('landing page', () => {
  test.beforeEach(async ({ page }) => { await page.goto('/'); });

  test('shows the tagline, the pitch and a way in', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Plan it · Split it · Settle it');
    await expect(page.getByText('Kaboom is a free app that helps friends plan outings, split the bill to the sen and settle up.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/signin');
  });

  test('describes only what works today', async ({ page }) => {
    for (const title of ['Invite by email or link', 'Split the bill', 'Settle up'])
      await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible();
    await expect(page.getByText('Coming soon: RSVPs, date voting and payment reminders.')).toBeVisible();
    // Nothing unbuilt is described as working: no maybe or can't-go answers, no Drive folder yet.
    await expect(page.getByText(/maybe|can't go|Drive/i)).toHaveCount(0);
  });

  test('uses Bree Serif for the heading', async ({ page }) => {
    await page.evaluate(() => document.fonts.ready);
    const family = await page.getByRole('heading', { level: 1 }).evaluate(el => getComputedStyle(el).fontFamily);
    expect(family).toContain('Bree Serif');
    expect(await page.evaluate(() => document.fonts.check('1em "Bree Serif"'))).toBe(true);
  });

  test('fits the screen without sideways scrolling', async ({ page }) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test('passes the accessibility scan', async ({ page }) => { await expectAccessible(page); });

  test('ends with who made it', async ({ page }) => {
    await expect(page.getByText('Made with love by Jun', { exact: true })).toBeVisible();
  });
});
