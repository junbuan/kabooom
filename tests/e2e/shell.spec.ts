import { test, expect, type Page } from '@playwright/test';
import { AINA, expectAccessible, signIn, uniqueEmail } from './helpers';

test.describe('signed out', () => {
  test('there is no nav', async ({ page }) => {
    for (const path of ['/', '/signin']) {
      await page.goto(path);
      await expect(page.locator('.rail')).toHaveCount(0);
    }
  });
});

test.describe('signed in', () => {
  test.use({ storageState: AINA });
  test.beforeEach(async ({ page }) => { await page.goto('/'); });

  test('every signed-in page ends with who made it', async ({ page }) => {
    for (const path of ['/', '/events', '/account']) {
      await page.goto(path);
      await expect(page.getByText('Made with love by Jun', { exact: true })).toBeVisible();
    }
  });

  test('Home is shown with Home marked current', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1, name: 'Hi, Aina' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
  });

  test('the nav is a rail on the left on wide screens and a pill at the bottom on phones', async ({ page, isMobile }) => {
    const box = (await page.locator('.rail nav').boundingBox())!;
    const { width, height } = page.viewportSize()!;
    if (isMobile) {
      expect(height - (box.y + box.height)).toBeLessThan(60);
      expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThan(40);
      expect(box.width).toBeGreaterThan(box.height);
    } else {
      expect(box.x).toBeLessThan(120);
      expect(box.height).toBeGreaterThan(box.width);
    }
  });

  test('the bottom pill never covers the end of the page', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phones only');
    const padding = await page.locator('main.page').evaluate(el => parseFloat(getComputedStyle(el).paddingBottom));
    const pill = (await page.locator('.rail nav').boundingBox())!;
    expect(padding).toBeGreaterThanOrEqual(pill.height + 28);
  });

  test('every nav item is at least 44px to tap', async ({ page }) => {
    const links = await page.locator('.rail nav a').all();
    expect(links).toHaveLength(4);
    for (const link of links) {
      const box = (await link.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
  });

  test('passes the accessibility scan', async ({ page }) => { await expectAccessible(page); });

  // Review U15: four stops in the nav before the content, on every page, with nothing to jump over them.
  test('the first stop is a link that skips to the content', async ({ page }) => {
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).toBeFocused();
    expect((await skip.boundingBox())!.y).toBeGreaterThanOrEqual(0);
    await page.keyboard.press('Enter');
    await expect(page.locator('main')).toBeFocused();
    await page.keyboard.press('Tab');
    // The next stop is in the page, not the nav.
    expect(await page.evaluate(() => document.activeElement?.closest('.rail') === null)).toBe(true);
  });

  test('the skip link stays out of sight until it has the keyboard', async ({ page }) => {
    const skip = page.getByRole('link', { name: 'Skip to content' });
    expect((await skip.boundingBox())!.y + (await skip.boundingBox())!.height).toBeLessThanOrEqual(0);
  });

  // Review U15, and suggestion 17: on a phone the icons carry their names.
  test('on a phone each nav icon has its name under it', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phones only');
    const nav = (await page.locator('.rail nav').boundingBox())!;
    for (const name of ['Home', 'Events', 'Notifications', 'Account']) {
      const link = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name });
      const label = link.locator('.label');
      await expect(label).toBeVisible();
      await expect(label).toHaveText(name);
      const text = (await label.boundingBox())!;
      const icon = (await link.locator('svg').boundingBox())!;
      expect(text.y).toBeGreaterThanOrEqual(icon.y + icon.height - 4);
      expect(text.x).toBeGreaterThanOrEqual(nav.x);
      expect(text.x + text.width).toBeLessThanOrEqual(nav.x + nav.width);
    }
  });

  test('on a wide screen the names show only when pointed at', async ({ page, isMobile }) => {
    test.skip(isMobile, 'wide screens only');
    await expect(page.locator('.rail .label').first()).toBeHidden();
  });
});

/** How far the footer's bottom edge sits above where it belongs: the bottom of the screen, less the page's own bottom padding. */
async function footerGap(page: Page): Promise<number> {
  await expect(page.getByText('Made with love by Jun', { exact: true })).toBeVisible();
  // Pages fade and slide in; measure once they've settled.
  await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running'));
  return page.locator('.site-footer').evaluate(footer => {
    const padding = parseFloat(getComputedStyle(footer.closest('main')!).paddingBottom);
    return window.innerHeight - padding - footer.getBoundingClientRect().bottom;
  });
}

test('the footer sits at the bottom of the screen on a short page, and after the content on a long one', async ({ page }) => {
  await page.goto('/signin');
  expect(Math.abs(await footerGap(page))).toBeLessThanOrEqual(1);
  await signIn(page, uniqueEmail('short'), 'Sam');
  await page.goto('/notifications');
  expect(Math.abs(await footerGap(page))).toBeLessThanOrEqual(1);
  // A page taller than the screen: the footer comes after everything, below the fold.
  await page.evaluate(() => { document.querySelector('main')!.firstElementChild!.insertAdjacentHTML('beforeend', '<div style="height: 3000px"></div>'); });
  expect(await footerGap(page)).toBeLessThan(-1000);
});
