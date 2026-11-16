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
    for (const title of ['Invite by email or link', "Who's coming", 'Pick a date together', 'Split the bill', 'Settle up', 'Activity'])
      await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible();
    await expect(page.getByText("Friends answer Going, Maybe or Can't go in a tap", { exact: false })).toBeVisible();
    await expect(page.getByText('Kaboom emails reminders to anyone who still owes.', { exact: false })).toBeVisible();
    // RSVPs, date voting and reminders are here now, so nothing is announced as coming soon.
    await expect(page.getByText(/coming soon/i)).toHaveCount(0);
    // Nothing unbuilt is described as working: no Drive folder yet.
    await expect(page.getByText(/Drive/i)).toHaveCount(0);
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
