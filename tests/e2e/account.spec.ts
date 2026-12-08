import { test, expect } from '@playwright/test';
import { AINA, signIn, uniqueEmail, expectAccessible } from './helpers';

test.describe('account page', () => {
  test.use({ storageState: AINA });
  test.beforeEach(async ({ page }) => { await page.goto('/account'); });

  test('shows who is signed in and what is set, with nothing to type into', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1, name: 'Account' })).toBeVisible();
    await expect(page.getByText('aina@example.com')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Account' })).toHaveAttribute('aria-current', 'page');
    for (const label of ['Display name', 'How to pay me', 'Payment QR code', 'Automatic reminders']) {
      await expect(page.getByText(label, { exact: true })).toBeVisible();
    }
    await expect(page.locator('main')).toContainText('Not added yet');
    await expect(page.getByRole('textbox')).toHaveCount(0);
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await expectAccessible(page);
  });

  test('Edit profile opens one form with every field and a single Save', async ({ page }) => {
    await page.getByRole('link', { name: 'Edit profile' }).click();
    await expect(page).toHaveURL(/\/account\/edit$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Edit profile' })).toBeVisible();
    for (const label of ['Display name', 'How to pay me', 'Payment QR code (optional)', 'Email me automatic reminders about money I owe']) {
      await expect(page.getByLabel(label)).toBeVisible();
    }
    await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(1);
    await expectAccessible(page);
  });

  test('saves a new display name and comes back to Account', async ({ page }) => {
    await page.getByRole('link', { name: 'Edit profile' }).click();
    await page.getByLabel('Display name').fill('Aina R');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page).toHaveURL(/\/account\?saved=1$/);
    await expect(page.getByRole('status')).toHaveText('Saved.');
    await expect(page.locator('main')).toContainText('Aina R');
    await page.getByRole('link', { name: 'Edit profile' }).click();
    await page.getByLabel('Display name').fill('Aina');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status')).toHaveText('Saved.');
  });

  test('refuses an empty name, keeps what was typed, and saves nothing', async ({ page }) => {
    await page.goto('/account/edit');
    await page.getByLabel('Display name').fill('   ');
    await page.getByLabel('How to pay me').fill('Typed but not saved');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Enter a name.')).toBeVisible();
    await expect(page.getByLabel('Display name')).toHaveValue('   ');
    await expect(page.getByLabel('How to pay me')).toHaveValue('Typed but not saved');
    await page.goto('/account');
    await expect(page.locator('main')).not.toContainText('Typed but not saved');
  });

  test('Cancel goes back to Account without changing anything', async ({ page }) => {
    await page.goto('/account/edit');
    await page.getByLabel('Display name').fill('Someone else');
    await page.getByRole('link', { name: 'Cancel' }).click();
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.locator('main')).not.toContainText('Someone else');
  });
});

test('a name with markup is shown as plain text', async ({ page }) => {
  await signIn(page, uniqueEmail('markup'), '<b>Zed</b>');
  await page.goto('/account');
  await expect(page.getByText('Signed in as <b>Zed</b>')).toBeVisible();
  await expect(page.locator('main b')).toHaveCount(0);
});

test('a form sent after the session ended leads to sign-in and back', async ({ page, context }) => {
  await signIn(page, uniqueEmail('expired'), 'Sam');
  await page.goto('/account/edit');
  await context.clearCookies();
  await page.getByLabel('Display name').fill('Sam B');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page).toHaveURL('/signin?next=%2Faccount%2Fedit');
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

test('without JavaScript, a picture too big to use keeps what was typed', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, storageState: AINA });
  const page = await context.newPage();
  await page.goto('/account/edit');
  await page.getByLabel('How to pay me').fill('Typed with a big picture');
  await page.getByLabel('Payment QR code (optional)').setInputFiles({ name: 'big.png', mimeType: 'image/png', buffer: Buffer.alloc(3 * 1024 * 1024) });
  // On a phone the nav pill floats over the foot of the page until it is scrolled to the end, as a person would.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText("That photo can't be used. Try another.")).toBeVisible();
  await expect(page.getByLabel('How to pay me')).toHaveValue('Typed with a big picture');
  await context.close();
});
