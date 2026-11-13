import { test, expect } from '@playwright/test';
import { AINA, signIn, uniqueEmail, expectAccessible } from './helpers';

test.describe('account page', () => {
  test.use({ storageState: AINA });
  test.beforeEach(async ({ page }) => { await page.goto('/account'); });

  test('shows who is signed in', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1, name: 'Account' })).toBeVisible();
    await expect(page.getByText('aina@example.com')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Account' })).toHaveAttribute('aria-current', 'page');
  });

  test('saves a new display name', async ({ page }) => {
    await page.getByLabel('Display name').fill('Aina R');
    await page.getByRole('button', { name: 'Save' }).first().click();
    await expect(page.getByRole('status')).toHaveText('Saved.');
    await page.reload();
    await expect(page.getByLabel('Display name')).toHaveValue('Aina R');
    await page.getByLabel('Display name').fill('Aina');
    await page.getByRole('button', { name: 'Save' }).first().click();
    await expect(page.getByRole('status')).toHaveText('Saved.');
  });

  test('refuses an empty name and keeps the old one', async ({ page }) => {
    await page.getByLabel('Display name').fill('   ');
    await page.getByRole('button', { name: 'Save' }).first().click();
    await expect(page.getByText('Enter a name.')).toBeVisible();
    // Nothing typed is lost: the field still holds what was sent.
    await expect(page.getByLabel('Display name')).toHaveValue('   ');
    await page.reload();
    await expect(page.getByLabel('Display name')).toHaveValue('Aina');
  });

  test('passes the accessibility scan', async ({ page }) => { await expectAccessible(page); });
});

test('a name with markup is shown as plain text', async ({ page }) => {
  await signIn(page, uniqueEmail('markup'), '<b>Zed</b>');
  await page.goto('/account');
  await expect(page.getByText('Signed in as <b>Zed</b>')).toBeVisible();
  await expect(page.locator('main b')).toHaveCount(0);
});

test('a form sent after the session ended leads to sign-in and back', async ({ page, context }) => {
  await signIn(page, uniqueEmail('expired'), 'Sam');
  await page.goto('/account');
  await context.clearCookies();
  await page.getByLabel('Display name').fill('Sam B');
  await page.getByRole('button', { name: 'Save' }).first().click();
  await expect(page).toHaveURL('/signin?next=%2Faccount');
});

test('signing out returns to the landing page and locks the account page', async ({ page }) => {
  await signIn(page, uniqueEmail('out'), 'Sam');
  await page.goto('/account');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
  await page.goto('/account');
  await expect(page).toHaveURL('/signin?next=%2Faccount');
});
