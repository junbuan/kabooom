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

  // Review #13: "DuitNow, or a bank transfer, or cash" did not fit on one line.
  test('How to pay me takes several lines, shows them as written, and refuses a note that is too long', async ({ page }) => {
    await page.goto('/account/edit');
    const note = 'DuitNow 012-345 6789\nMaybank 5123 4567 8901\nOr cash, any time';
    await page.getByLabel('How to pay me').fill(note);
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page).toHaveURL(/\/account\?saved=1$/);
    expect(await page.locator('.pay-note').innerText()).toBe(note);
    await page.goto('/account/edit');
    await expect(page.getByLabel('How to pay me')).toHaveValue(note);

    // Too long: the box stops typing at 600, and a note sent past that (without the box's own limit) is refused beside the
    // field, with what was typed kept.
    const tooLong = 'x'.repeat(601);
    await expect(page.getByLabel('How to pay me')).toHaveAttribute('maxlength', '600');
    await page.getByLabel('How to pay me').evaluate(box => box.removeAttribute('maxlength'));
    await page.getByLabel('How to pay me').fill(tooLong);
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Keep it to 600 characters or fewer.')).toBeVisible();
    await expect(page.getByLabel('How to pay me')).toHaveValue(tooLong);
    await page.goto('/account');
    expect(await page.locator('.pay-note').innerText()).toBe(note);

    // Leave the account as it was.
    await page.goto('/account/edit');
    await page.getByLabel('How to pay me').fill('');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page).toHaveURL(/\/account\?saved=1$/);
    await expect(page.locator('.pay-note')).toHaveText('Not added yet');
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
