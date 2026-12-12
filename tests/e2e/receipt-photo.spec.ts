import { test, expect, type Page } from '@playwright/test';
import { expectAccessible, newEventAsOrganiser } from './helpers';

const RECEIPT = 'tests/fixtures/receipt.jpg';

/** Adds a bill from the receipt fixture (the fake reader reads it as "Test Restaurant", RM 275.50), leaves the page on it, returns its address. */
async function billWithPhoto(page: Page): Promise<string> {
  await newEventAsOrganiser(page);
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await page.getByLabel('Receipt photo').setInputFiles(RECEIPT);
  await expect(page.getByRole('status')).toHaveText('Read RM 275.50 at Test Restaurant. Check it before saving.');
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Test Restaurant' })).toBeVisible();
  return page.url();
}

const viewerOf = (page: Page) => page.getByRole('dialog', { name: 'Receipt photo' });
const closeOf = (page: Page) => page.getByRole('button', { name: 'Close receipt photo' });
const opener = (page: Page) => page.getByRole('link', { name: 'Receipt photo' });
const photoWidth = (page: Page) => viewerOf(page).getByRole('img').evaluate(img => (img as HTMLImageElement).naturalWidth);

test('the receipt photo opens over the bill, and the X or Esc puts you back on it', async ({ page }) => {
  const bill = await billWithPhoto(page);
  await expect(viewerOf(page)).toBeHidden();
  await opener(page).click();
  await expect(viewerOf(page)).toBeVisible();
  await expect(page).toHaveURL(bill);
  await expect.poll(() => photoWidth(page)).toBeGreaterThan(0);
  await expect(closeOf(page)).toBeFocused();
  await expectAccessible(page);
  const box = (await closeOf(page).boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);

  await closeOf(page).click();
  await expect(viewerOf(page)).toBeHidden();
  await expect(page).toHaveURL(bill);
  await expect(opener(page)).toBeFocused();

  await opener(page).click();
  await page.keyboard.press('Escape');
  await expect(viewerOf(page)).toBeHidden();
  await expect(opener(page)).toBeFocused();
});

// Review Focus 3: a long receipt scrolls underneath the X, which stays where a thumb can reach it.
test('a tall receipt scrolls under an X that stays in view, and the bill behind does not scroll', async ({ page }) => {
  await billWithPhoto(page);
  const tall = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="6000" viewBox="0 0 600 6000"><rect width="600" height="6000" fill="#fff"/></svg>';
  await page.route('**/bills/*/photo', route => route.fulfill({ contentType: 'image/svg+xml', body: tall }));
  await opener(page).click();
  const scroller = viewerOf(page).locator('.photo-viewer-scroll');
  await expect.poll(() => scroller.evaluate(el => el.scrollHeight > el.clientHeight + 500)).toBe(true);
  await scroller.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect.poll(() => scroller.evaluate(el => el.scrollTop)).toBeGreaterThan(500);
  await expect(closeOf(page)).toBeInViewport();
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden');
});

// Review Focus 4: the photo can't be had (deleted meanwhile, no signal).
test('a photo that cannot be loaded says so, the X still closes the viewer, and opening it again tries again', async ({ page }) => {
  await billWithPhoto(page);
  await page.route('**/bills/*/photo', route => route.abort());
  await opener(page).click();
  await expect(viewerOf(page).getByText("Couldn't load the photo. Close this and try again.")).toBeVisible();
  await closeOf(page).click();
  await expect(viewerOf(page)).toBeHidden();
  await page.unroute('**/bills/*/photo');
  await opener(page).click();
  await expect.poll(() => photoWidth(page)).toBeGreaterThan(0);
  await expect(viewerOf(page).getByText("Couldn't load the photo.")).toBeHidden();
});

test('without scripts "Receipt photo" is still a link to the photo itself', async ({ browser, page }) => {
  const bill = await billWithPhoto(page);
  const plain = await (await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() })).newPage();
  await plain.goto(bill);
  await expect(opener(plain)).toHaveAttribute('href', `${new URL(bill).pathname}/photo`);
  await expect(viewerOf(plain)).toBeHidden();
});
