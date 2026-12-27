import { test, expect, type Locator, type Page } from './test';
import { changeWaitingMeal, expectAccessible, joinedFriend, newEventAsOrganiser, seedMember, seedWaitingMeals } from './helpers';

/**
 * A page comes back after a button press where it was, with its panels open and its typing kept, and its message comes to the person
 * (scripts/keep-place.ts). A payer with eight meals to approve used to be sent back to the top of the bill eight times.
 */

const PEOPLE = ['Fariq', 'Mei', 'Kumar', 'Siti', 'Wei Jie', 'Nadia', 'Hafiz', 'Priya'];

/** Adds a bill of RM 200.00 to the event and opens it. Returns its address. */
async function newBill(page: Page, eventUrl: string, { equally = false } = {}): Promise<string> {
  await page.goto(`${eventUrl}/bills/new`);
  await page.getByLabel('What it was').fill('Haidilao SS15');
  await page.getByLabel('Total').fill('200.00');
  if (equally) await page.getByLabel('Equally').check();
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Haidilao SS15' })).toBeVisible();
  return page.url();
}

/** A bill with a meal waiting from each of PEOPLE, open on the payer's page. Returns its address. */
async function billToApprove(page: Page): Promise<string> {
  const billUrl = await newBill(page, await newEventAsOrganiser(page));
  await seedWaitingMeals(billUrl, PEOPLE);
  await page.reload();
  await expect(nextStep(page)).toContainText('8 meals waiting for you');
  return billUrl;
}

const nextStep = (page: Page) => page.getByRole('region', { name: 'Next step' });
const rowOf = (page: Page, name: string) => page.getByRole('row', { name: new RegExp(name) });
const topOf = (el: Locator) => el.evaluate(node => node.getBoundingClientRect().top);
const scrolled = (page: Page) => page.evaluate(() => scrollY);

/** Scrolls until `el` is `y` pixels down the screen, and says where that left it: a page can't scroll past its ends. */
async function bringTo(el: Locator, y: number): Promise<number> {
  await el.evaluate((node, to) => scrollBy({ top: node.getBoundingClientRect().top - to, behavior: 'instant' }), y);
  return topOf(el);
}
/** Expects `el` to be where it was on the screen, give or take what no one can see. */
async function expectStill(el: Locator, was: number): Promise<void> {
  await expect.poll(async () => Math.abs(await topOf(el) - was)).toBeLessThanOrEqual(2);
}

/** Counts how often a page fades in from now on. Moving between pages keeps the window, so the count lasts. */
async function countFades(page: Page): Promise<() => Promise<number>> {
  await page.evaluate(() => {
    const counted = window as unknown as { fades: number };
    const animate = Element.prototype.animate;
    counted.fades = 0;
    Element.prototype.animate = function (...args) {
      if (this.matches('main')) counted.fades += 1;
      return animate.apply(this, args);
    };
  });
  return () => page.evaluate(() => (window as unknown as { fades: number }).fades);
}

test('approving a meal far down a bill leaves the page where it was', async ({ page }) => {
  await billToApprove(page);
  const fades = await countFades(page);
  const priya = rowOf(page, 'Priya');
  const was = await bringTo(priya, 400);
  expect(await scrolled(page)).toBeGreaterThan(200);
  await priya.getByRole('button', { name: 'Approve' }).click();
  await expect(priya).toContainText('Approved');
  await expectStill(priya, was);
  // It is the page they were on, so it doesn't fade in like another one.
  expect(await fades()).toBe(0);
  // Her Approve has gone. The keyboard is on her row, not on the button that took its place: a second Enter would do something else.
  await expect(priya).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(priya.getByRole('button', { name: 'Not on this bill' })).toBeFocused();
});

test('it does so for someone who asked for less motion as well', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await billToApprove(page);
  const priya = rowOf(page, 'Priya');
  const was = await bringTo(priya, 400);
  await priya.getByRole('button', { name: 'Approve' }).click();
  await expect(priya).toContainText('Approved');
  await expectStill(priya, was);
  await expect(page.locator('.lit')).toHaveCount(0);
});

test('correcting a price lights up the dish and whoever had it, for a moment', async ({ page }) => {
  const eventUrl = await newEventAsOrganiser(page);
  for (const name of ['Fariq', 'Mei']) await seedMember(new URL(eventUrl).pathname.split('/')[2], name);
  await newBill(page, eventUrl);
  await page.getByText('Split by item', { exact: true }).click();
  await page.getByLabel('Items, one to a line').fill('Tom yum 30.00\nSatay 24.00');
  await page.getByRole('button', { name: 'Add items' }).click();
  for (const [name, dish] of [['Fariq', 'Satay'], ['Mei', 'Tom yum']]) {
    const row = rowOf(page, name);
    await row.getByText('Tick for them', { exact: true }).click();
    await row.getByRole('checkbox', { name: new RegExp(`^${dish}`) }).check();
    await row.getByRole('button', { name: 'Save' }).click();
    await expect(row).toContainText('Approved');
  }
  // What is lit as the page comes back: which list it is in, and whom or what it is about.
  await page.evaluate(() => {
    document.addEventListener('astro:after-swap', () => {
      (window as unknown as { lit: string[] }).lit = [...document.querySelectorAll<HTMLElement>('.lit')].map(row => {
        const typed = row.querySelector<HTMLInputElement>('input[name="name"]')?.value;
        return `${row.dataset.row!.split(':')[0]}: ${typed ?? row.textContent!.match(/Fariq|Mei|Tom yum|Satay/)?.[0]}`;
      });
    });
  });
  await page.getByText('Edit items', { exact: true }).click();
  await page.getByLabel('Price of Satay').fill('26.00');
  await page.getByRole('button', { name: 'Save Satay' }).click();
  await expect(rowOf(page, 'Fariq')).toContainText('RM 26.00');
  // Satay is listed twice for a payer: where they tick their own, and where they edit it.
  expect(await page.evaluate(() => (window as unknown as { lit: string[] }).lit)).toEqual(['claims: Satay', 'items: Satay', 'people: Fariq']);
  await expect(page.locator('.lit')).toHaveCount(0);
});

test('what the page has to say comes to someone further down it, and covers nothing', async ({ page, isMobile }) => {
  const billUrl = await billToApprove(page);
  await seedMember(new URL(billUrl).pathname.split('/')[2], 'Zara');
  await page.reload();
  const zara = rowOf(page, 'Zara');
  const was = await bringTo(zara, 420);
  await zara.getByRole('button', { name: 'Nudge Zara' }).click();
  const said = page.getByRole('status').filter({ hasText: 'Nudge sent.' });
  await expect(said).toBeInViewport({ ratio: 1 });
  await expectStill(zara, was);

  const [bar, step, nav] = await Promise.all([page.locator('[data-message-bar]'), nextStep(page), page.locator('.rail')].map(async el => (await el.boundingBox())!));
  expect(bar.y).toBeGreaterThanOrEqual(step.y + step.height);
  if (isMobile) expect(bar.y + bar.height).toBeLessThanOrEqual(nav.y);
  else expect(step.y).toBeGreaterThanOrEqual(nav.y + nav.height);
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(said).toHaveCount(0);
  await expectStill(zara, was);
});

test('a button in the bar that follows the screen leaves what is on screen where it was', async ({ page }) => {
  await billToApprove(page);
  const mei = rowOf(page, 'Mei');
  // The bar is at the top of the screen by now, and the row goes just under it.
  await bringTo(mei, 300);
  const under = await nextStep(page).evaluate(el => el.getBoundingClientRect().bottom);
  const was = await bringTo(mei, under + 12);
  // Pressed without Playwright's own click, which scrolls up to where the bar would be if it didn't follow the screen.
  await nextStep(page).getByRole('button', { name: 'Approve all waiting (8)' }).dispatchEvent('click');
  await expect(rowOf(page, 'Priya')).toContainText('Approved');
  await expectStill(mei, was);
});

test('Edit items stays open while you work down it, and keeps what you have not saved yet', async ({ page }) => {
  await newBill(page, await newEventAsOrganiser(page));
  await page.getByText('Split by item', { exact: true }).click();
  await page.getByLabel('Items, one to a line').fill('Tom yum 30.00\nFried rice 20.00\nTeh tarik 6.00\nSatay 24.00');
  await page.getByRole('button', { name: 'Add items' }).click();
  await expect(page.getByText('4 items, RM 80.00.')).toBeVisible();
  // Splitting by item asked one thing and has its answer, so it isn't open any more.
  await expect(page.getByLabel('Price of Satay')).toBeHidden();

  await page.getByText('Edit items', { exact: true }).click();
  await page.getByLabel('Price of Teh tarik').fill('8.00');
  await page.getByLabel('Price of Satay').fill('26.00');
  const save = page.getByRole('button', { name: 'Save Satay' });
  const was = await bringTo(save, 400);
  await save.click();
  await expect(page.getByText('4 items, RM 82.00.')).toBeVisible();
  await expect(page.getByLabel('Price of Satay')).toBeVisible();
  await expect(page.getByLabel('Price of Teh tarik')).toHaveValue('8.00');
  await expect(save).toBeFocused();
  await expectStill(save, was);
  // The one that was waiting can be saved now, as it was typed.
  await page.getByRole('button', { name: 'Save Teh tarik' }).click();
  await expect(page.getByText('4 items, RM 84.00.')).toBeVisible();
});

test('removing someone from a long list leaves the list open, at the person above', async ({ page }) => {
  const eventUrl = await newEventAsOrganiser(page);
  for (const name of [...PEOPLE, 'Aiman', 'Bala', 'Chong', 'Devi', 'Ezra']) await seedMember(new URL(eventUrl).pathname.split('/')[2], name);
  await page.reload();
  await page.getByText('Show 4 more', { exact: true }).click();
  const devi = page.locator('.member-list li', { hasText: 'Devi' });
  const ezra = page.locator('.member-list li', { hasText: 'Ezra' });
  const was = await bringTo(devi, 300);
  await ezra.getByText('Remove', { exact: true }).click();
  await ezra.getByRole('button', { name: 'Remove Ezra' }).click();
  await expect(ezra).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Member removed.' })).toBeInViewport({ ratio: 1 });
  await expect(devi).toBeVisible();
  await expectStill(devi, was);
  await expect(devi).toBeFocused();
});

test('a bill that is closed starts at its top, like the new page it has become', async ({ page }) => {
  const eventUrl = await newEventAsOrganiser(page);
  for (const name of PEOPLE) await seedMember(new URL(eventUrl).pathname.split('/')[2], name);
  await newBill(page, eventUrl, { equally: true });
  const fades = await countFades(page);
  await bringTo(page.getByRole('button', { name: 'Close bill' }), 300);
  expect(await scrolled(page)).toBeGreaterThan(200);
  await page.getByRole('button', { name: 'Close bill' }).click();
  await expect(page.getByRole('button', { name: 'Reopen bill' })).toBeAttached();
  await expect.poll(() => scrolled(page)).toBe(0);
  expect(await fades()).toBe(1);
});

test('a refusal says why where it can be read, and the page stays', async ({ page }) => {
  const billUrl = await billToApprove(page);
  await changeWaitingMeal('Priya', billUrl, 4200);
  const priya = rowOf(page, 'Priya');
  const was = await bringTo(priya, 400);
  await page.getByLabel('Name', { exact: true }).fill('Uncle Lim');
  await bringTo(priya, was);
  await priya.getByRole('button', { name: 'Approve' }).click();
  const why = page.getByRole('alert').filter({ hasText: 'Priya changed this meal. Check it again.' });
  await expect(why).toBeInViewport({ ratio: 1 });
  await expect(priya).toContainText('RM 42.00');
  await expectStill(priya, was);
  await expect(priya.getByRole('button', { name: 'Approve' })).toBeFocused();
  // What was typed in another form is still there.
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Uncle Lim');
  // The next thing that is sent puts the message away.
  await priya.getByRole('button', { name: 'Approve' }).click();
  await expect(priya).toContainText('Approved');
  await expect(why).toHaveCount(0);
});

test('what was refused is still there to put right after something else is pressed', async ({ page }) => {
  await billToApprove(page);
  await page.getByText('Split by item', { exact: true }).click();
  const lines = page.getByLabel('Items, one to a line');
  await lines.fill('Tom yum 30.00\nRoti canai');
  await page.getByRole('button', { name: 'Add items' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'needs a price at the end' })).toBeVisible();
  await rowOf(page, 'Priya').getByRole('button', { name: 'Approve' }).click();
  await expect(rowOf(page, 'Priya')).toContainText('Approved');
  await expect(lines).toBeVisible();
  await expect(lines).toHaveValue('Tom yum 30.00\nRoti canai');
});

test('a long form that is refused goes to the field at fault', async ({ page }) => {
  await newEventAsOrganiser(page);
  await page.goto('/events/new');
  await page.getByLabel('Title').fill('Supper');
  await page.getByLabel('Start date').fill('2030-05-04');
  await page.getByLabel('End date').fill('2030-05-01');
  await page.getByLabel('Place').fill('SS2');
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 560 });
  await page.getByRole('button', { name: 'Create event' }).click();
  await expect(page.getByLabel('End date')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#field-endDate-error')).toBeInViewport({ ratio: 1 });
  await expect(page.getByLabel('End date')).toBeFocused();
  await expect(page.locator('[data-message-bar]')).toHaveCount(0);
  await expect(page.getByLabel('Title')).toHaveValue('Supper');
});

test('someone who scrolls on while they wait stays where they went', async ({ page }) => {
  const billUrl = await billToApprove(page);
  const priya = rowOf(page, 'Priya');
  const was = await bringTo(priya, 300);
  let answered = () => {};
  const waiting = new Promise<void>(resolve => { answered = resolve; });
  await page.route(url => url.pathname === new URL(billUrl).pathname, async route => {
    if (route.request().method() === 'POST') await waiting;
    await route.continue();
  });
  await priya.getByRole('button', { name: 'Approve' }).click();
  await page.evaluate(() => scrollBy({ top: -150, behavior: 'instant' }));
  answered();
  await expect(priya).toContainText('Approved');
  await expectStill(priya, was + 150);
});

test('the next row can be pressed before the last one is answered, and the page settles on it', async ({ page }) => {
  const billUrl = await billToApprove(page);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  // The server has done what the first press asked, and its answer is slow to arrive.
  let done = () => {};
  const firstDone = new Promise<void>(resolve => { done = resolve; });
  let posts = 0;
  await page.route(url => url.pathname === new URL(billUrl).pathname, async route => {
    if (route.request().method() !== 'POST' || ++posts > 1) return route.continue();
    await route.fetch({ maxRedirects: 0 });
    done();
  });
  const [mei, kumar] = [rowOf(page, 'Mei'), rowOf(page, 'Kumar')];
  await bringTo(mei, 160);
  await mei.getByRole('button', { name: 'Approve' }).click();
  await firstDone;
  const was = await bringTo(kumar, 300);
  await kumar.getByRole('button', { name: 'Approve' }).click();
  await expect(kumar).toContainText('Approved');
  await expect(mei).toContainText('Approved');
  await expectStill(kumar, was);
  await expect(kumar).toBeFocused();
  expect(errors).toEqual([]);
});

test('Back after a press goes to the page before, at its old place, with no message on it', async ({ page }) => {
  const billUrl = await billToApprove(page);
  const eventUrl = billUrl.replace(/\/bills\/.*/, '');
  await seedMember(new URL(billUrl).pathname.split('/')[2], 'Zara');
  await page.goto(eventUrl);
  const link = page.locator('.bill-list').getByRole('link', { name: /Haidilao SS15/ });
  await bringTo(link, 300);
  const left = await scrolled(page);
  await link.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Haidilao SS15' })).toBeVisible();
  // The bill grows out of its row, and nothing under it can be pressed until it has.
  await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running'));
  const zara = rowOf(page, 'Zara');
  await bringTo(zara, 420);
  const at = await scrolled(page);
  await zara.getByRole('button', { name: 'Nudge Zara' }).click();
  await expect(page.locator('[data-message-bar]')).toBeVisible();

  // Its message had an address of its own, so the bill as it was is one step back, and the event another.
  await page.goBack();
  await expect(page.locator('[data-message-bar]')).toHaveCount(0);
  await expect.poll(async () => Math.abs(await scrolled(page) - at)).toBeLessThanOrEqual(2);
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'Steamboat Night' })).toBeVisible();
  await expect.poll(async () => Math.abs(await scrolled(page) - left)).toBeLessThanOrEqual(2);
});

test('a bill that someone deleted in the meantime says so, from its top', async ({ browser, page }) => {
  const eventUrl = await newEventAsOrganiser(page);
  const fariq = await joinedFriend(browser, page, eventUrl, 'Fariq');
  await fariq.goto(`${eventUrl}/bills/new`);
  await fariq.getByLabel('What it was').fill('Satay Kajang');
  await fariq.getByLabel('Total').fill('80.00');
  await fariq.getByRole('button', { name: 'Save bill' }).click();
  await expect(fariq.getByRole('heading', { level: 1, name: 'Satay Kajang' })).toBeVisible();
  await seedWaitingMeals(fariq.url(), PEOPLE);
  await page.goto(fariq.url());
  await fariq.getByLabel('More actions').click();
  await fariq.getByText('Delete', { exact: true }).click();
  await fariq.getByRole('button', { name: 'Delete bill' }).click();
  await fariq.waitForURL(eventUrl);

  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await bringTo(rowOf(page, 'Priya'), 300);
  await rowOf(page, 'Priya').getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeInViewport();
  expect(await scrolled(page)).toBe(0);
  expect(errors).toEqual([]);
});

test('a long message wraps on a narrow phone, inside the screen and under the bar above it', async ({ browser, page }) => {
  const eventUrl = await newEventAsOrganiser(page);
  const friend = await joinedFriend(browser, page, eventUrl, 'Fariq');
  await newBill(page, eventUrl, { equally: true });
  await page.getByRole('button', { name: 'Close bill' }).click();
  await expect(page.getByRole('button', { name: 'Reopen bill' })).toBeVisible();
  await friend.setViewportSize({ width: 320, height: 640 });
  await friend.goto(eventUrl);
  await friend.getByText('Leave event', { exact: true }).click();
  await friend.getByText('Yes, leave', { exact: true }).click();
  await friend.getByRole('button', { name: "Yes, I'm sure. Leave" }).click();
  const why = friend.getByRole('alert').filter({ hasText: "You're still on a bill here" });
  await expect(why).toBeInViewport({ ratio: 1 });
  await expect(friend.getByRole('button', { name: 'Close', exact: true })).toBeInViewport({ ratio: 1 });
  expect(await friend.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
