import { test, expect } from '@playwright/test';
import { AINA, expectAccessible, newEventAsOrganiser } from './helpers';

/** Help, privacy (in English and in Bahasa Malaysia), terms and contact: readable by anyone, linked from every footer, the sign-in page and the receipt box. */

const PAGES = [
  { link: 'Help', path: '/help', heading: 'Help' },
  { link: 'Privacy', path: '/privacy', heading: 'Privacy notice' },
  { link: 'Terms', path: '/terms', heading: 'Terms of use' },
  { link: 'Contact', path: '/contact', heading: 'Contact' },
];

test.describe('signed out', () => {
  test('every page is readable, and linked from the footer of the landing page and the sign-in page', async ({ page }) => {
    for (const from of ['/', '/signin']) {
      for (const { link, path, heading } of PAGES) {
        await page.goto(from);
        const footer = page.getByRole('navigation', { name: 'About Kabooom' });
        await footer.getByRole('link', { name: link, exact: true }).click();
        await expect(page).toHaveURL(new RegExp(`${path}$`));
        await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
        // Under the Kabooom mark, with no nav: a visitor is not in the app.
        await expect(page.locator('.rail')).toHaveCount(0);
        await expect(page.getByText('Made with love by Jun', { exact: true })).toBeVisible();
      }
    }
  });

  test('the sign-in page says what signing in means, with the terms and the privacy notice a tap away', async ({ page }) => {
    await page.goto('/signin');
    const line = page.locator('.auth-legal');
    await expect(line).toContainText('By signing in you agree to the Terms of use and have read the Privacy notice');
    await line.getByRole('link', { name: 'Terms of use' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Terms of use' })).toBeVisible();
    await page.goBack();
    await page.locator('.auth-legal').getByRole('link', { name: 'Privacy notice' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Privacy notice' })).toBeVisible();
    await page.goBack();
    await page.locator('.auth-legal').getByRole('link', { name: 'Notis Privasi' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Notis Privasi' })).toBeVisible();
  });

  test('the privacy notice comes in Bahasa Malaysia too, each pointing to the other', async ({ page }) => {
    await page.goto('/privacy');
    await expect(page.getByRole('heading', { level: 2, name: 'Receipt photos and Google Gemini' })).toBeVisible();
    await expect(page.getByText('Updated 10 December 2026')).toBeVisible();
    await page.getByRole('link', { name: 'Bahasa Malaysia' }).click();
    await expect(page).toHaveURL(/\/privacy\/ms$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Notis Privasi' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Gambar resit dan Google Gemini' })).toBeVisible();
    await expect(page.getByText('Dikemas kini 10 Disember 2026')).toBeVisible();
    await expect(page.locator('.doc')).toHaveAttribute('lang', 'ms');
    await page.getByRole('link', { name: 'English', exact: true }).click();
    await expect(page).toHaveURL(/\/privacy$/);
  });

  test('a link to a part of a page goes to it', async ({ page }) => {
    await page.goto('/help');
    await page.getByRole('link', { name: 'How splitting works' }).click();
    await expect(page).toHaveURL(/\/help#splitting$/);
    await expect(page.getByRole('heading', { level: 2, name: 'How splitting works' })).toBeInViewport();
    // A link from one page to a part of another.
    await page.getByRole('link', { name: 'Privacy notice', exact: true }).first().click();
    await expect(page).toHaveURL(/\/privacy#receipts$/);
    await expect(page.getByRole('heading', { level: 2, name: 'Receipt photos and Google Gemini' })).toBeInViewport();
  });

  test('Contact shows an address to write to, to copy, and opens an email about a problem', async ({ page }) => {
    await page.goto('/contact');
    await expect(page.getByLabel('Email address')).toHaveValue('hello@kabooom.test');
    await expect(page.getByRole('link', { name: 'Write an email' })).toHaveAttribute('href', 'mailto:hello@kabooom.test?subject=Kabooom%3A%20a%20question');
    const report = await page.getByRole('link', { name: 'Report a problem' }).getAttribute('href');
    expect(report).toMatch(/^mailto:hello@kabooom\.test\?subject=Kabooom%3A%20a%20problem&body=/);
    expect(decodeURIComponent(report!.split('&body=')[1])).toContain('What I was trying to do:');
    await expect(page.getByRole('button', { name: 'Copy address' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Edit profile' })).toHaveAttribute('href', '/account/edit');
  });

  test('every page passes the accessibility check, in light and dark', async ({ page }) => {
    for (const path of ['/help', '/privacy', '/privacy/ms', '/terms', '/contact']) {
      await page.goto(path);
      await expectAccessible(page);
    }
    await page.emulateMedia({ colorScheme: 'dark' });
    for (const path of ['/privacy', '/help', '/contact']) {
      await page.goto(path);
      await expectAccessible(page);
    }
  });
});

test.describe('signed in', () => {
  test.use({ storageState: AINA });

  test('the pages open inside the app, with the nav, and the footer links to the rest', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('navigation', { name: 'About Kabooom' }).getByRole('link', { name: 'Help', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Help' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
    await page.getByRole('navigation', { name: 'About Kabooom' }).getByRole('link', { name: 'Privacy', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Privacy notice' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
    await expectAccessible(page);
  });

  test('the footer links are at least 44px to tap', async ({ page }) => {
    await page.goto('/account');
    for (const { link } of PAGES) {
      const box = (await page.getByRole('navigation', { name: 'About Kabooom' }).getByRole('link', { name: link, exact: true }).boundingBox())!;
      expect(box.height, link).toBeGreaterThanOrEqual(44);
      expect(box.width, link).toBeGreaterThanOrEqual(44);
    }
  });
});

test('beside the receipt photo box, what Google does with it, and a link to how Kabooom handles photos', async ({ page }) => {
  await newEventAsOrganiser(page);
  await page.getByRole('link', { name: 'Add a bill' }).click();
  const hint = page.locator('#photo-hint');
  await expect(hint).toContainText('Receipt photos are read by Google Gemini.');
  await expect(hint).toContainText("Google may use them to improve its products, so don't photograph anything private.");
  await hint.getByRole('link', { name: 'How Kabooom handles photos' }).click();
  await expect(page).toHaveURL(/\/privacy#receipts$/);
  await expect(page.getByRole('heading', { level: 2, name: 'Receipt photos and Google Gemini' })).toBeInViewport();
});
