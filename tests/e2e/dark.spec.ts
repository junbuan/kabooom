import { test, expect, type Page } from '@playwright/test';
import { AINA, expectAccessible, joinedFriend, newEventAsOrganiser } from './helpers';

// Review #18: with the phone set to dark, the site stayed cream. `npm run test:e2e:dark` runs every test this way; these are the
// ones that always do, so a page that stops being readable in dark is caught in an ordinary run.
test.use({ colorScheme: 'dark' });

const DARK_BG = 'rgb(27, 29, 21)';
const LIGHT_TEXT = 'rgb(243, 236, 218)';
const look = (page: Page) => page.evaluate(() => {
  const style = getComputedStyle(document.body);
  return { background: style.backgroundColor, color: style.color };
});

test('the landing page and sign-in turn dark, with the browser bar to match', async ({ page }) => {
  await page.goto('/');
  expect(await look(page)).toEqual({ background: DARK_BG, color: LIGHT_TEXT });
  await expect(page.locator('meta[name="theme-color"][media="(prefers-color-scheme: dark)"]')).toHaveAttribute('content', '#1B1D15');
  await expectAccessible(page);
  await page.goto('/signin');
  expect(await look(page)).toEqual({ background: DARK_BG, color: LIGHT_TEXT });
  await expectAccessible(page);
});

test.describe('signed in', () => {
  test.use({ storageState: AINA });

  test('Home, Events, Notifications and Account are dark and readable', async ({ page }) => {
    for (const path of ['/', '/events', '/events/new', '/notifications', '/account', '/account/edit']) {
      await page.goto(path);
      expect(await look(page), path).toMatchObject({ background: DARK_BG });
      await expectAccessible(page);
    }
  });
});

test('an event with members and a bill, with the nav, is readable in dark', async ({ browser }) => {
  const host = await (await browser.newContext({ colorScheme: 'dark' })).newPage();
  const eventUrl = await newEventAsOrganiser(host, 'Aina');
  await joinedFriend(browser, host, eventUrl, 'Fariq');
  await host.goto(eventUrl);
  await expect(host.getByRole('heading', { level: 1, name: 'Steamboat Night' })).toBeVisible();
  await expectAccessible(host);

  await host.getByRole('link', { name: 'Add a bill' }).click();
  await expect(host.getByRole('heading', { level: 1, name: 'Add a bill' })).toBeVisible();
  await expectAccessible(host);
  await host.getByLabel('What it was').fill('Haidilao SS15');
  await host.getByLabel('Total').fill('275.50');
  await host.getByRole('button', { name: 'Save bill' }).click();
  await expect(host.getByRole('heading', { level: 1, name: 'Haidilao SS15' })).toBeVisible();
  await expectAccessible(host);
  // The buttons keep their writing readable: a light button with dark text.
  const save = host.getByRole('button', { name: 'Save' }).first();
  await expect(save).toBeVisible();
  expect(await save.evaluate(el => ({ background: getComputedStyle(el).backgroundColor, color: getComputedStyle(el).color }))).toEqual({
    background: 'rgb(233, 221, 191)', color: 'rgb(27, 29, 21)',
  });
});
