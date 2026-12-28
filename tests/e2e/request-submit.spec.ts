import { test, expect, type Browser, type Page } from './test';
import { newEventAsOrganiser, signIn, uniqueEmail } from './helpers';

/**
 * iPhones before iOS 16 have no `form.requestSubmit()`, and three things here send a form with it: the sign-in code once it is in, the
 * answer kept through sign-in, and a bill saved while its photo is still being made smaller. src/scripts/request-submit.ts puts it back.
 * Taking it out of this browser stands in for such a phone: its buttons still send their forms as ever.
 */
async function olderPhone(browser: Browser, options: Parameters<Browser['newContext']>[0] = {}): Promise<{ page: Page; mistakes: string[] }> {
  const context = await browser.newContext(options);
  await context.addInitScript(() => { delete (HTMLFormElement.prototype as Partial<HTMLFormElement>).requestSubmit; });
  const page = await context.newPage();
  const mistakes: string[] = [];
  page.on('pageerror', error => mistakes.push(error.message));
  return { page, mistakes };
}

test('without requestSubmit, the sign-in code still sends itself, once', async ({ browser }) => {
  const { page, mistakes } = await olderPhone(browser);
  const tries: string[] = [];
  page.on('request', request => { if (request.url().includes('/api/auth/sign-in/email-otp')) tries.push(request.url()); });
  // `signIn` types the code and never taps Sign in.
  await signIn(page, uniqueEmail('older'), 'Fariq');
  await expect(page.getByRole('heading', { level: 1, name: /^Hi, / })).toBeVisible();
  expect(tries).toHaveLength(1);
  expect(mistakes).toEqual([]);
});

test('without requestSubmit, the answer tapped on an invitation is still kept through sign-in', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const link = await host.getByRole('textbox', { name: 'Invite link' }).inputValue();

  const { page: friend, mistakes } = await olderPhone(browser);
  await friend.goto(link);
  await friend.getByRole('group', { name: 'Your answer' }).getByRole('link', { name: 'Maybe' }).click();
  await friend.waitForURL(/\/signin\?next=%2Fjoin%2F/);
  await signIn(friend, uniqueEmail('friend'), 'Fariq');
  await expect(friend).toHaveURL(eventUrl);
  // The button that was tapped, not the first of the three.
  await expect(friend.getByRole('heading', { level: 3, name: 'Maybe (1)' })).toBeVisible();
  expect(mistakes).toEqual([]);
});

test('without requestSubmit, a bill saved while its photo is still being made smaller goes by itself', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const { page, mistakes } = await olderPhone(browser, { storageState: await host.context().storageState() });
  // The photo takes as long to make smaller as the test says.
  await page.addInitScript(() => {
    const real = window.createImageBitmap.bind(window) as (image: ImageBitmapSource) => Promise<ImageBitmap>;
    const go = new Promise<void>(resolve => { (window as unknown as { photoIsReady: () => void }).photoIsReady = resolve; });
    window.createImageBitmap = (async (image: ImageBitmapSource) => { await go; return real(image); }) as typeof window.createImageBitmap;
  });

  await page.goto(`${eventUrl}/bills/new`);
  await page.getByLabel('What it was').fill('Haidilao SS15');
  await page.getByLabel('Total').fill('275.50');
  await page.getByLabel('Receipt photo').setInputFiles('tests/fixtures/receipt.jpg');
  await page.getByRole('button', { name: 'Save bill' }).click();
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/bills\/new$/);
  await page.evaluate(() => (window as unknown as { photoIsReady: () => void }).photoIsReady());
  // No second tap on Save.
  await expect(page.getByRole('heading', { level: 1, name: 'Haidilao SS15' })).toBeVisible();
  expect((await page.request.get(`${page.url()}/photo`)).headers()['content-type']).toBe('image/jpeg');
  expect(mistakes).toEqual([]);
});
