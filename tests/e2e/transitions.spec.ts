import { test, expect, type Page } from '@playwright/test';
import { AINA, signIn, uniqueEmail } from './helpers';

type Tagged = { kabooomTag?: number };
const tag = (selector: string) => { (document.querySelector(selector) as unknown as Tagged).kabooomTag = 1; };
const tagged = (selector: string) => (document.querySelector(selector) as unknown as Tagged).kabooomTag === 1;
const account = (page: Page) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Account' });

test.describe('between signed-in pages', () => {
  test.use({ storageState: AINA });

  test('only the content is replaced; the page body and the nav stay put', async ({ page }) => {
    await page.goto('/');
    for (const selector of ['body', '.rail', 'main']) await page.evaluate(tag, selector);
    await account(page).click();
    await expect(page).toHaveURL('/account');
    await expect(page.getByRole('heading', { level: 1, name: 'Account' })).toBeVisible();
    expect(await page.evaluate(tagged, 'body')).toBe(true);
    expect(await page.evaluate(tagged, '.rail')).toBe(true);
    expect(await page.evaluate(tagged, 'main')).toBe(false);
    await expect(account(page)).toHaveAttribute('aria-current', 'page');
  });

  test('the nav highlight travels to the new item', async ({ page }) => {
    await page.goto('/');
    const indicator = page.locator('.rail .indicator');
    const before = await indicator.evaluate(el => el.getBoundingClientRect().toJSON());
    await account(page).click();
    await expect.poll(async () => {
      const now = await indicator.evaluate(el => el.getBoundingClientRect().toJSON());
      return Math.abs(now.x - before.x) + Math.abs(now.y - before.y);
    }).toBeGreaterThan(40);
  });

  test('with reduced motion nothing animates and navigation still works', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await account(page).click();
    await expect(page).toHaveURL('/account');
    // Reduced motion clamps every CSS transition to 0.01ms rather than removing it, so one can still be
    // "running" for a single frame. Anything long enough to see would be a failure.
    const visible = await page.evaluate(() =>
      document.getAnimations().filter(a => a.playState === 'running' && Number(a.effect?.getTiming().duration ?? 0) > 50).length);
    expect(visible).toBe(0);
  });
});

// Signs out, so it uses its own account rather than the shared session.
test('leaving the signed-in pages drops the nav', async ({ page }) => {
  await signIn(page, uniqueEmail('swap'), 'Sam');
  await page.goto('/account');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.locator('.rail')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
});
