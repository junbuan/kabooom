import { test, expect, type Locator, type Page } from './test';
import { AINA, expectAccessible, signIn, uniqueEmail } from './helpers';

/**
 * Whether a floating pill is really frosted, so that what scrolls under it blurs instead of showing through sharp behind its names.
 * It needs its own blur: the build's CSS minifier once kept only a -webkit- copy of it, which Chrome ignores. And nothing between it
 * and the page may be a backdrop root (a view-transition-name, a filter, an opacity under 1, a mask, a clip-path, a blend mode or a blur
 * of its own): a pill inside one blurs only what is inside that too, which is nothing.
 */
async function frost(pill: Locator) {
  return pill.evaluate(el => {
    const stops: string[] = [];
    for (let up = el.parentElement; up && up !== document.documentElement; up = up.parentElement) {
      const style = getComputedStyle(up);
      const value = (property: string) => style.getPropertyValue(property);
      if (value('view-transition-name') !== 'none' || value('filter') !== 'none' || Number(value('opacity')) < 1
        || value('mask-image') !== 'none' || value('clip-path') !== 'none' || value('mix-blend-mode') !== 'normal'
        || value('backdrop-filter') !== 'none') stops.push(up.className || up.localName);
    }
    return { blur: getComputedStyle(el).getPropertyValue('backdrop-filter'), stops };
  });
}

test.describe('signed out', () => {
  test('there is no nav', async ({ page }) => {
    for (const path of ['/', '/signin']) {
      await page.goto(path);
      await expect(page.locator('.rail')).toHaveCount(0);
    }
  });

  test('the light and dark button floats in a frosted pill', async ({ page }) => {
    await page.goto('/');
    const { blur, stops } = await frost(page.locator('.theme-corner'));
    expect(blur).toContain('blur(');
    expect(stops).toEqual([]);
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

  test('the nav is a pill centred on the screen: at the bottom on phones, at the top on wide screens', async ({ page, isMobile }) => {
    const box = (await page.locator('.rail nav').boundingBox())!;
    const { width, height } = page.viewportSize()!;
    expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThan(40);
    expect(box.width).toBeGreaterThan(box.height);
    if (isMobile) expect(height - (box.y + box.height)).toBeLessThan(60);
    else expect(box.y).toBeLessThan(40);
  });

  // On PC the page's headings and amounts scroll under the nav's names, so the frost matters as much as on a phone.
  test('the nav and the light and dark button are frosted pills', async ({ page }) => {
    for (const pill of [page.locator('.rail nav'), page.locator('.rail .theme-wrap')]) {
      const { blur, stops } = await frost(pill);
      expect(blur).toContain('blur(');
      expect(stops).toEqual([]);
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

  // Review U15, and suggestion 17: the icons carry their names, on a phone and, now that the pill is the nav at every width, on PC too.
  test('each nav icon has its name under it', async ({ page }) => {
    const nav = (await page.locator('.rail nav').boundingBox())!;
    for (const name of ['Home', 'Events', 'Alerts', 'Account']) {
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

  // No page is ever stored, so one fetched ahead of a tap was thrown away and made again: twice the work for one visit, and a whole file
  // of someone's data for a pointer that only passed over its link.
  test('nothing is fetched until it is opened', async ({ page, isMobile }) => {
    test.skip(isMobile, 'a phone has no pointer to pass over a link');
    await page.goto('/account', { waitUntil: 'networkidle' });
    const asked: string[] = [];
    page.on('request', request => {
      const { pathname } = new URL(request.url());
      // The site's own scripts, styles and pictures are stored, and cost nothing to look at again.
      if (!pathname.startsWith('/_astro/')) asked.push(pathname);
    });
    await page.locator('.rail').getByRole('link', { name: 'Events' }).hover();
    await page.waitForTimeout(400);
    await page.getByRole('link', { name: 'Download my data' }).hover();
    await page.waitForTimeout(400);
    expect(asked).toEqual([]);
    // Opened, it is fetched, once.
    await page.locator('.rail').getByRole('link', { name: 'Events' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Events' })).toBeVisible();
    expect(asked).toEqual(['/events']);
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
