import { test, expect, type Page } from '@playwright/test';
import { EVENT_DATE, expectAccessible, newEventAsOrganiser, seedMember, signIn, uniqueEmail } from './helpers';

/**
 * The layout glitches the review measured (U3, U4, U8 to U14). Each check states the review's own number or symptom, so a
 * regression shows as the thing a person would see.
 */

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** A page's content rises in when it arrives; measuring before it has settled sees two things at two moments. */
const settled = (page: Page) => page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running'), undefined, { timeout: 5000 });
const box = async (page: Page, selector: string) => { await settled(page); return (await page.locator(selector).first().boundingBox())!; };

/** Makes a closed, equally split bill with Mei on it, on a new event. Returns the event's address and the bill's. */
async function closedBill(page: Page, title = 'Boba run'): Promise<{ eventUrl: string; billUrl: string }> {
  const eventUrl = await newEventAsOrganiser(page, 'Aina');
  await seedMember(new URL(eventUrl).pathname.split('/')[2], 'Mei');
  await page.goto(eventUrl);
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await page.getByLabel('What it was').fill(title);
  await page.getByLabel('Total').fill('20.00');
  await page.getByLabel('Equally').check();
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  const billUrl = page.url();
  await page.getByRole('button', { name: 'Close bill' }).click();
  await expect(page.getByRole('button', { name: 'Reopen bill' })).toBeVisible();
  return { eventUrl, billUrl };
}

test.describe('long titles', () => {
  // U3: an event named with one long unbroken word (a pasted address, say) made the bill page wider than the phone.
  test('a bill page does not grow wider than the screen', async ({ page }) => {
    await signIn(page, uniqueEmail('long'), 'Aina');
    await page.goto('/events/new');
    await page.getByLabel('Title').fill(`https://example.com/${'a'.repeat(60)}`);
    await page.getByLabel('Start date').fill(EVENT_DATE);
    await page.getByLabel('Place').fill('Haidilao SS15');
    await page.getByRole('button', { name: 'Create event' }).click();
    await page.getByRole('link', { name: 'Add a bill' }).click();
    await page.getByLabel('What it was').fill('Dinner');
    await page.getByLabel('Total').fill('20.00');
    await page.getByRole('button', { name: 'Save bill' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Dinner' })).toBeVisible();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await page.goto(page.url().replace(/\/bills\/[^/]+$/, ''));
    expect(await sideways(page)).toBeLessThanOrEqual(0);
  });
});

test.describe('forms', () => {
  // U4: the End time box dropped about 14px, and grew, when End date showed its error.
  test('End time stays level with End date when End date shows an error', async ({ page }) => {
    await signIn(page, uniqueEmail('pair'), 'Aina');
    await page.goto('/events/new');
    await page.getByLabel('Title').fill('Steamboat Night');
    await page.getByLabel('Start date').fill(EVENT_DATE);
    await page.getByLabel('Place').fill('Haidilao SS15');
    await page.getByLabel('End date (optional)').fill('2020-01-01');
    await page.getByRole('button', { name: 'Create event' }).click();
    await expect(page.getByText('The end must be after the start.')).toBeVisible();
    await settled(page);
    const endDate = (await page.getByLabel('End date (optional)').boundingBox())!;
    const endTime = (await page.getByLabel('End time (optional)').boundingBox())!;
    expect(endTime.y).toBeCloseTo(endDate.y, 0);
    expect(endTime.height).toBeCloseTo(endDate.height, 0);
  });
});

test.describe('empty states and small gaps', () => {
  // U8: "Nothing coming up." sat 4px to the right of its heading.
  test('an empty list lines up with its heading', async ({ page }) => {
    await signIn(page, uniqueEmail('empty'), 'Aina');
    await page.goto('/events');
    await expect(page.locator('p.empty')).toHaveCSS('padding-left', '0px');
    await expect(page.locator('p.empty')).toHaveCSS('padding-right', '0px');
    const heading = await box(page, '#events-coming-up');
    const empty = await box(page, 'p.empty');
    expect(empty.x).toBeCloseTo(heading.x, 0);
  });

  // U9: a gap of about 40px under Copy link, before the sentence about the link.
  test('the invite link box sits close to its sentence', async ({ page }) => {
    await newEventAsOrganiser(page);
    await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible();
    await settled(page);
    const copy = await box(page, '[data-copy-link]');
    const hint = await box(page, '#link-hint');
    expect(hint.y - (copy.y + copy.height)).toBeLessThanOrEqual(24);
    // The line the "Copied" message appears in stays in the page, for screen readers.
    await expect(page.locator('[data-copy-status]')).toHaveAttribute('aria-live', 'polite');
  });
});

test.describe('a closed bill', () => {
  // U10: the heading read "Everyone:", and rows wrapped one way for one person and another for the next.
  test('says Everyone, and each row has the name on the left and the amount on the right', async ({ page }) => {
    await closedBill(page);
    await expect(page.getByRole('heading', { level: 2, name: 'Everyone', exact: true })).toBeVisible();
    await settled(page);
    const rows = page.locator('.share-list li');
    expect(await rows.count()).toBe(2);
    for (const row of await rows.all()) {
      const outer = (await row.boundingBox())!;
      const name = (await row.locator('.share-name').boundingBox())!;
      const amount = (await row.locator('.amount').boundingBox())!;
      expect(name.x - outer.x).toBeLessThan(2);
      expect(outer.x + outer.width - (amount.x + amount.width)).toBeLessThan(2);
      expect(Math.abs(name.y - amount.y)).toBeLessThan(6);
    }
    await expectAccessible(page);
  });
});

test.describe('an open bill', () => {
  // U11: "You're on this bill" and its link were 16px out of line.
  test("your status and its link sit on one line", async ({ page }) => {
    const eventUrl = await newEventAsOrganiser(page, 'Aina');
    await seedMember(new URL(eventUrl).pathname.split('/')[2], 'Mei');
    await page.goto(eventUrl);
    await page.getByRole('link', { name: 'Add a bill' }).click();
    await page.getByLabel('What it was').fill('Boba run');
    await page.getByLabel('Total').fill('20.00');
    await page.getByLabel('Equally').check();
    await page.getByRole('button', { name: 'Save bill' }).click();
    await settled(page);
    const status = (await page.locator('.your-status').boundingBox())!;
    const link = (await page.getByRole('button', { name: "I'm not on this bill" }).boundingBox())!;
    expect(Math.abs((status.y + status.height / 2) - (link.y + link.height / 2))).toBeLessThan(4);
    // On a phone each person's row is no taller than it needs to be: the status and its action share a line when they fit.
    const row = (await page.getByRole('row', { name: /Mei/ }).boundingBox())!;
    expect(row.height).toBeLessThan(90);
  });
});

test.describe('wide screens', () => {
  // U12: at 1920px the nav sat at the edge of the screen, about 360px from the page. It is now a pill at the top, centred like the page's
  // column, so at any width it sits over the column (tests/e2e/centred-column.spec.ts has the column's own measurements).
  test('the nav sits over the page, not at the edge of a wide screen', async ({ page }) => {
    await signIn(page, uniqueEmail('wide'), 'Aina');
    for (const width of [1920, 1280]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto('/');
      const rail = await box(page, '.rail');
      const column = await box(page, '.page-body');
      expect(rail.x, `the nav's left edge at ${width}px`).toBeGreaterThanOrEqual(column.x);
      expect(rail.x + rail.width, `the nav's right edge at ${width}px`).toBeLessThanOrEqual(column.x + column.width);
    }
  });
});

test.describe('the Events header', () => {
  // The owner's sketch: no Search button (Enter searches), New event at the end of the search box's row where that button was, and
  // History at the end of the Coming up heading's row. Both rows end where the tickets under them end.
  test('New event ends the search row and History ends the Coming up row', async ({ page }) => {
    await newEventAsOrganiser(page);
    await page.goto('/events');
    const middle = (b: { y: number; height: number }) => b.y + b.height / 2;
    const end = (b: { x: number; width: number }) => b.x + b.width;
    const search = await box(page, '#events-search');
    const newEvent = (await page.getByRole('link', { name: 'New event' }).boundingBox())!;
    const heading = await box(page, '#events-coming-up');
    const history = (await page.getByRole('link', { name: 'History' }).boundingBox())!;
    const tickets = await box(page, '.event-list');
    await expect(page.getByRole('search').getByRole('button')).toHaveCount(0);
    expect(newEvent.x).toBeGreaterThan(end(search));
    expect(Math.abs(middle(newEvent) - middle(search))).toBeLessThanOrEqual(1);
    expect(Math.abs(newEvent.height - search.height)).toBeLessThanOrEqual(1);
    expect(Math.abs(end(newEvent) - end(tickets))).toBeLessThanOrEqual(1);
    expect(history.x).toBeGreaterThan(end(heading));
    expect(Math.abs(middle(history) - middle(heading))).toBeLessThanOrEqual(1);
    expect(Math.abs(end(history) - end(tickets))).toBeLessThanOrEqual(1);
  });

  // The same row on the narrowest phone: New event keeps its name and stays on the row, and the box keeps room for its placeholder.
  test('on a 320px phone New event keeps its name, beside a box wide enough for its placeholder', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await signIn(page, uniqueEmail('narrow'), 'Aina');
    await page.goto('/events');
    const search = await box(page, '#events-search');
    const newEvent = page.getByRole('link', { name: 'New event' });
    await expect(newEvent).toHaveText('New event');
    const button = (await newEvent.boundingBox())!;
    expect(Math.abs((button.y + button.height / 2) - (search.y + search.height / 2))).toBeLessThanOrEqual(1);
    // The room left in the box beside its placeholder, measured in the site's font once it has loaded.
    await page.evaluate(async () => { await document.fonts.ready; });
    const room = await page.locator('#events-search').evaluate((input: HTMLInputElement) => {
      const style = getComputedStyle(input);
      const context = document.createElement('canvas').getContext('2d')!;
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const edges = ['borderLeftWidth', 'borderRightWidth', 'paddingLeft', 'paddingRight'] as const;
      const inside = input.getBoundingClientRect().width - edges.reduce((sum, edge) => sum + parseFloat(style[edge]), 0);
      return inside - context.measureText(input.placeholder).width;
    });
    // Chrome keeps about 15px at the end of a search box for its clear button, even while the box is empty.
    expect(room).toBeGreaterThan(20);
  });
});

test.describe('page changes', () => {
  // U13: an uncaught AbortError ("Transition was skipped") was logged on every tap of a nav icon.
  test('tapping the nav logs no uncaught errors', async ({ page }) => {
    const problems: string[] = [];
    page.on('pageerror', error => problems.push(`pageerror: ${error.message}`));
    page.on('console', message => { if (message.type() === 'error') problems.push(`console: ${message.text()}`); });
    await signIn(page, uniqueEmail('nav'), 'Aina');
    const nav = page.getByRole('navigation', { name: 'Main' });
    for (const name of ['Events', 'Alerts', 'Account', 'Home', 'Events']) {
      await nav.getByRole('link', { name }).click();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    }
    expect(problems).toEqual([]);
  });
});

test.describe('tap targets', () => {
  const tall = (target: { width: number; height: number }) => {
    expect(target.height).toBeGreaterThanOrEqual(44);
    expect(target.width).toBeGreaterThanOrEqual(44);
  };

  // U14: "All events" on Home was 71 by 23; "Payment details" on a bill, 306 by 24; the logo on sign-in, 342 by 40.
  test('the small links and summaries are at least 44px', async ({ browser, page }) => {
    const { eventUrl } = await closedBill(page);
    await page.goto('/');
    tall((await page.getByRole('link', { name: 'All events' }).boundingBox())!);
    await page.goto(eventUrl);
    await page.getByRole('link', { name: /Boba run/ }).click();
    tall((await page.getByText('Payment details', { exact: true }).boundingBox())!);
    const out = await (await browser.newContext()).newPage();
    await out.goto('/signin');
    tall((await out.getByRole('link', { name: 'Kabooom home' }).boundingBox())!);
    await out.goto('/');
    tall((await out.getByRole('link', { name: 'Kabooom home' }).boundingBox())!);
  });
});
