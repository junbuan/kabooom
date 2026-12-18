import { test, expect } from '@playwright/test';
import { expectAccessible } from './helpers';

test.describe('landing page', () => {
  test.beforeEach(async ({ page }) => { await page.goto('/'); });

  test('shows the tagline, the pitch and a way in', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Plan it · Split it · Settle it');
    await expect(page.getByText('Kabooom is a free app that helps friends plan outings, split the bill to the sen and settle up.')).toBeVisible();
    // One way in, said as what it gets you, with what signing in takes under it: no password.
    const start = page.getByRole('link', { name: "Get started, it's free" });
    await expect(start.first()).toHaveAttribute('href', '/signin');
    await expect(page.getByText('No password: sign in with a 6-digit code emailed to you.').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Already have an account? Sign in' })).toHaveAttribute('href', '/signin');
  });

  // The page used to end after the last blurb with nowhere to go.
  test('ends with the way in again, after everything it says', async ({ page }) => {
    const closing = page.getByRole('region', { name: 'Plan the next one in Kabooom' });
    await expect(closing.getByRole('link', { name: "Get started, it's free" })).toHaveAttribute('href', '/signin');
    await expect(closing).toContainText('Free, and it takes a minute to start.');
    const [last, button] = await Promise.all([
      page.getByRole('heading', { level: 2, name: 'Notifications' }).boundingBox(),
      closing.getByRole('link', { name: "Get started, it's free" }).boundingBox(),
    ]);
    expect(button!.y).toBeGreaterThan(last!.y);
    expect(await page.getByRole('link', { name: "Get started, it's free" }).count()).toBe(2);
  });

  test('describes only what works today', async ({ page }) => {
    for (const title of ['Invite by email or link', "Who's coming", 'Pick a date together', 'Split the bill', 'Settle up', 'Notifications'])
      await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible();
    await expect(page.getByText("Friends answer Going, Maybe or Can't go in a tap", { exact: false })).toBeVisible();
    await expect(page.getByText('Kabooom emails reminders to anyone who still owes.', { exact: false })).toBeVisible();
    // RSVPs, date voting and reminders are here now, so nothing is announced as coming soon.
    await expect(page.getByText(/coming soon/i)).toHaveCount(0);
    // Nothing unbuilt is described as working: no Drive folder yet.
    await expect(page.getByText(/Drive/i)).toHaveCount(0);
  });

  test('draws an icon above each thing it does, in the order they are listed', async ({ page }) => {
    const icons = page.locator('.feature > svg.feature-icon');
    await expect(icons).toHaveCount(6);
    expect(await icons.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-icon')))).toEqual(['mail', 'users', 'calendar', 'receipt', 'check-circle', 'bell']);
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

  test('is described to search engines and link previews as it describes itself', async ({ page, request }) => {
    const meta = (selector: string) => page.locator(`head meta[${selector}]`).getAttribute('content');
    const pitch = 'Kabooom is a free app that helps friends plan outings, split the bill to the sen and settle up.';
    expect(await meta('name="description"')).toBe(pitch);
    expect(await meta('property="og:description"')).toBe(pitch);
    expect(await meta('property="og:title"')).toBe(await page.title());
    expect(await meta('name="twitter:card"')).toBe('summary_large_image');
    // The preview picture is fetched by chat apps, which aren't signed in.
    const image = (await meta('property="og:image"'))!;
    expect(new URL(image).pathname).toBe('/og.png');
    const response = await request.get(new URL(image).pathname, { maxRedirects: 0 });
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toBe('image/png');
  });

  test('passes the accessibility scan', async ({ page }) => { await expectAccessible(page); });

  test('ends with who made it', async ({ page }) => {
    await expect(page.getByText('Made with love by Jun', { exact: true })).toBeVisible();
  });
});
