import { test, expect, type Page } from '@playwright/test';
import { newEventAsOrganiser, signIn, uniqueEmail } from './helpers';

/**
 * The PC layout (1150px and wider): a signed-in page is one column centred in the window, the nav pill above it at the
 * top. Below 1150px none of this applies (the pill is at the bottom), so these run on the desktop project only.
 */

const WIDTHS = [1150, 1280, 1440, 1920];

/** A page's content rises in when it arrives; measuring before it has settled sees two things at two moments. */
const settled = (page: Page) => page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running'), undefined, { timeout: 5000 });

/** Opens `path` in a window `width` wide and measures the column, the footer and the nav. */
async function columnAt(page: Page, width: number, path: string) {
  await page.setViewportSize({ width, height: 800 });
  await page.goto(path);
  await settled(page);
  const box = async (selector: string) => (await page.locator(selector).first().boundingBox())!;
  return {
    body: await box('.page-body'),
    footer: await box('.site-footer'),
    nav: await box('.rail nav'),
    ...(await page.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }))),
  };
}

test.describe('centred column on PC', () => {
  test.skip(({ isMobile }) => isMobile, 'the PC layout only');

  test.beforeEach(async ({ page }) => { await signIn(page, uniqueEmail('col'), 'Aina'); });

  test('Home is a 640px column centred in the window', async ({ page }) => {
    for (const width of WIDTHS) {
      const { body, clientWidth } = await columnAt(page, width, '/');
      expect(Math.round(body.width), `column width at ${width}px`).toBe(640);
      expect(Math.abs(body.x + body.width / 2 - clientWidth / 2), `column centre at ${width}px`).toBeLessThanOrEqual(2);
    }
  });

  test('the column starts clear of the nav', async ({ page }) => {
    for (const width of WIDTHS) {
      for (const path of ['/', '/help']) {
        const { body, nav } = await columnAt(page, width, path);
        expect(body.y, `${path} at ${width}px`).toBeGreaterThanOrEqual(nav.y + nav.height + 24);
      }
    }
  });

  test('Help is a 760px column', async ({ page }) => {
    for (const width of WIDTHS) {
      const { body, clientWidth } = await columnAt(page, width, '/help');
      expect(Math.round(body.width), `column width at ${width}px`).toBe(760);
      expect(Math.abs(body.x + body.width / 2 - clientWidth / 2), `column centre at ${width}px`).toBeLessThanOrEqual(2);
    }
  });

  test('the footer sits under the column', async ({ page }) => {
    for (const width of WIDTHS) {
      const { body, footer } = await columnAt(page, width, '/');
      expect(Math.abs(footer.x - body.x), `footer left edge at ${width}px`).toBeLessThanOrEqual(1);
      expect(Math.abs(footer.width - body.width), `footer width at ${width}px`).toBeLessThanOrEqual(1);
    }
  });

  test('nothing scrolls sideways', async ({ page }) => {
    for (const width of WIDTHS) {
      for (const path of ['/', '/help', '/events/new']) {
        const { overflow } = await columnAt(page, width, path);
        expect(overflow, `${path} at ${width}px`).toBeLessThanOrEqual(0);
      }
    }
  });
});

/** Signs in as a new organiser, plans an event and adds a bill to it. Returns the bill's address. */
async function eventWithBill(page: Page): Promise<string> {
  await newEventAsOrganiser(page, 'Aina');
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await page.getByLabel('What it was').fill('Boba run');
  await page.getByLabel('Total').fill('20.00');
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Boba run' })).toBeVisible();
  return page.url();
}

test.describe('an event with a bill on PC', () => {
  test.skip(({ isMobile }) => isMobile, 'the PC layout only');

  test('a bill and the Bills dashboard are 760px columns, and the next-step bar stays inside the bill', async ({ page }) => {
    const billUrl = await eventWithBill(page);
    const dashboardUrl = billUrl.replace(/\/bills\/[^/]+$/, '/bills');
    for (const width of WIDTHS) {
      for (const url of [billUrl, dashboardUrl]) {
        const { body, clientWidth, overflow } = await columnAt(page, width, url);
        expect(Math.round(body.width), `column width of ${url} at ${width}px`).toBe(760);
        expect(Math.abs(body.x + body.width / 2 - clientWidth / 2), `column centre of ${url} at ${width}px`).toBeLessThanOrEqual(2);
        expect(overflow, `${url} at ${width}px`).toBeLessThanOrEqual(0);
      }
      const { body } = await columnAt(page, width, billUrl);
      const bar = (await page.locator('.next-step').boundingBox())!;
      expect(bar.x, `next-step bar's left edge at ${width}px`).toBeGreaterThanOrEqual(body.x - 1);
      expect(bar.x + bar.width, `next-step bar's right edge at ${width}px`).toBeLessThanOrEqual(body.x + body.width + 1);
    }
  });

  // The nav is at the top on PC, so the bar that sticks to the top of a bill sticks just under it instead of sliding beneath it.
  test('scrolled down a bill, the next-step bar sticks just under the nav', async ({ page }) => {
    const billUrl = await eventWithBill(page);
    for (const width of WIDTHS) {
      await columnAt(page, width, billUrl);
      await page.evaluate(() => window.scrollTo(0, 600));
      await page.waitForFunction(() => window.scrollY > 300);
      const nav = (await page.locator('.rail nav').boundingBox())!;
      const bar = (await page.locator('.next-step').boundingBox())!;
      expect(bar.y, `next-step bar's top at ${width}px`).toBeCloseTo(nav.y + nav.height + 8, 0);
    }
  });

  test("Home's groups are stacked in one column", async ({ page }) => {
    await eventWithBill(page);
    for (const width of WIDTHS) {
      await columnAt(page, width, '/');
      const tracks = await page.locator('.home-groups').evaluate(el => getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length);
      expect(tracks, `columns of Home's groups at ${width}px`).toBe(1);
      const comingUp = (await page.locator('section[aria-labelledby="home-coming-up"]').boundingBox())!;
      const bills = (await page.locator('section[aria-labelledby="home-bills"]').boundingBox())!;
      expect(Math.abs(bills.x - comingUp.x), `bills group's left edge at ${width}px`).toBeLessThanOrEqual(1);
      expect(bills.y, `bills group's top at ${width}px`).toBeGreaterThanOrEqual(comingUp.y + comingUp.height);
    }
  });
});

test.describe('pages without the nav on PC', () => {
  test.skip(({ isMobile }) => isMobile, 'the PC layout only');

  // The centred column belongs to the pages with the nav. The landing page, sign-in and the pages of words for someone signed out
  // keep their own width, footer included: the page's body and its footer fill what the page leaves them.
  test('the landing page, sign-in and Help keep their own width and footer', async ({ page }) => {
    for (const width of WIDTHS) {
      for (const path of ['/', '/signin', '/help']) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(path);
        await settled(page);
        const room = await page.locator('main.plain').evaluate(el => {
          const box = el.getBoundingClientRect();
          const { paddingLeft, paddingRight } = getComputedStyle(el);
          return { x: box.x + parseFloat(paddingLeft), width: box.width - parseFloat(paddingLeft) - parseFloat(paddingRight) };
        });
        const body = (await page.locator('.page-body').boundingBox())!;
        const footer = (await page.locator('.site-footer').boundingBox())!;
        for (const [name, box] of [['body', body], ['footer', footer]] as const) {
          expect(Math.abs(box.x - room.x), `${name}'s left edge on ${path} at ${width}px`).toBeLessThanOrEqual(1);
          expect(Math.abs(box.width - room.width), `${name}'s width on ${path} at ${width}px`).toBeLessThanOrEqual(1);
        }
      }
    }
  });
});
