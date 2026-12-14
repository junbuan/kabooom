import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { contrastRatio } from '../../src/lib/color';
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

const NOT_A_PHOTO = "That photo can't be used. Try another.";
const attached = (page: Page) => page.locator('[data-photo-attached]');

/** Opens Add a bill on a fresh event. */
async function addBillPage(page: Page): Promise<void> {
  await newEventAsOrganiser(page);
  await page.getByRole('link', { name: 'Add a bill' }).click();
}

test('on a phone, Take a photo opens the camera and Choose from gallery the library, and the photo is saved with the bill', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'These two buttons are for touch screens');
  await addBillPage(page);
  await expect(page.getByLabel('Receipt photo')).toBeHidden();
  const [camera] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Take a photo' }).click()]);
  expect(await camera.element().getAttribute('capture')).toBe('environment');
  await camera.setFiles(RECEIPT);
  await expect(attached(page)).toHaveText('Photo attached: receipt.jpg');
  await expect(page.getByRole('status')).toHaveText('Read RM 275.50 at Test Restaurant. Check it before saving.');
  await expectAccessible(page);
  const [library] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Choose from gallery' }).click()]);
  expect(await library.element().getAttribute('capture')).toBeNull();
  await library.setFiles(RECEIPT);
  await expect(attached(page)).toHaveText('Photo attached: receipt.jpg');
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('link', { name: 'Receipt photo' })).toBeVisible();
});

test('on a laptop there is one Choose a photo button and no camera button', async ({ page, isMobile }) => {
  test.skip(isMobile, 'A laptop has no touch screen');
  await addBillPage(page);
  await expect(page.getByRole('button', { name: 'Take a photo' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Choose from gallery' })).toHaveCount(0);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Choose a photo' }).click()]);
  expect(await chooser.element().getAttribute('capture')).toBeNull();
  await chooser.setFiles(RECEIPT);
  await expect(attached(page)).toHaveText('Photo attached: receipt.jpg');
});

test('without scripts the plain picker shows and the buttons do not', async ({ browser, page }) => {
  const eventUrl = await newEventAsOrganiser(page);
  const plain = await (await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() })).newPage();
  await plain.goto(`${eventUrl}/bills/new`);
  await expect(plain.getByLabel('Receipt photo')).toBeVisible();
  await expect(plain.getByRole('button', { name: /Take a photo|Choose/ })).toHaveCount(0);
});

// Review Focus 2: a camera's file name is one long word.
test('a long file name wraps instead of widening the page', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'The phone is where a page can be too wide');
  await addBillPage(page);
  const name = `PXL_${'20261212_134455123_'.repeat(8)}MP.jpg`;
  const [library] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Choose from gallery' }).click()]);
  await library.setFiles({ name, mimeType: 'image/jpeg', buffer: readFileSync(RECEIPT) });
  await expect(attached(page)).toContainText('Photo attached: PXL_');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

// Review Focus 1: nothing is shown as attached when the form holds no photo. A good photo is attached first, so the line has something to go
// stale with: a refusal that left it standing would show here.
test('a file that is not a photo is refused, and nothing is shown as attached', async ({ page }) => {
  await addBillPage(page);
  await page.getByLabel('Receipt photo').setInputFiles(RECEIPT);
  await expect(attached(page)).toHaveText('Photo attached: receipt.jpg');
  await page.getByLabel('Receipt photo').setInputFiles({ name: 'receipt.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('<!doctype html><title>Not a receipt</title>') });
  await expect(page.getByRole('status')).toHaveText(NOT_A_PHOTO);
  await expect(attached(page)).toHaveText('');
  await expect(page.getByLabel('Receipt photo')).toHaveValue('');
});

/** A computed colour such as "rgba(0, 0, 0, 0.72)" as [red, green, blue, alpha]. */
function parseRgba(css: string): [number, number, number, number] {
  const [red, green, blue, alpha = 1] = (css.match(/[\d.]+/g) ?? []).map(Number);
  return [red, green, blue, alpha];
}
const hex = (channels: number[]) => '#' + channels.map(value => Math.round(value).toString(16).padStart(2, '0')).join('');

// Review finding: on a phone the X is the only way out (no Esc, no back gesture in the home-screen app), and a see-through white disc on a
// white receipt scrolled under it was white on white.
test('the X is still seen when a white receipt is scrolled under it', async ({ page }) => {
  await billWithPhoto(page);
  const white = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="6000" viewBox="0 0 600 6000"><rect width="600" height="6000" fill="#fff"/></svg>';
  await page.route('**/bills/*/photo', route => route.fulfill({ contentType: 'image/svg+xml', body: white }));
  await opener(page).click();
  const scroller = viewerOf(page).locator('.photo-viewer-scroll');
  await expect.poll(() => scroller.evaluate(el => el.scrollHeight > el.clientHeight + 500)).toBe(true);
  await scroller.evaluate(el => { el.scrollTop = 300; });
  const [iconColor, discColor] = await closeOf(page).evaluate(button => [getComputedStyle(button).color, getComputedStyle(button).backgroundColor]);
  const [red, green, blue, alpha] = parseRgba(discColor);
  // What the disc looks like where the white paper is under it.
  const disc = hex([red, green, blue].map(channel => channel * alpha + 255 * (1 - alpha)));
  expect(contrastRatio(hex(parseRgba(iconColor).slice(0, 3)), disc)).toBeGreaterThanOrEqual(3);
  expect(contrastRatio(disc, '#ffffff')).toBeGreaterThanOrEqual(3);
});

// Review finding: a live region that is display:none while empty is often not read out when it fills (see .link-status in pages.css). Where no
// receipt reader is set up, the line under the photo buttons is the only word that a pick worked.
test('the line under the photo buttons stays in the page while empty, so a screen reader hears it fill', async ({ page }) => {
  await addBillPage(page);
  await expect(attached(page)).toHaveText('');
  await expect(attached(page)).not.toHaveCSS('display', 'none');
});

test("the viewer's note stays in the page while empty, so a screen reader hears it fill", async ({ page }) => {
  await billWithPhoto(page);
  await opener(page).click();
  await expect.poll(() => photoWidth(page)).toBeGreaterThan(0);
  const note = viewerOf(page).locator('.photo-viewer-note');
  await expect(note).toHaveText('');
  await expect(note).not.toHaveCSS('display', 'none');
});
