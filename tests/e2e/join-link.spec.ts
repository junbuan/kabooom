import { test, expect } from '@playwright/test';
import { expectAccessible, newEventAsOrganiser, signIn, uniqueEmail } from './helpers';

test('a friend joins through the shared link after signing in', async ({ browser }) => {
  const host = await (await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const link = await host.getByRole('textbox', { name: 'Invite link' }).inputValue();
  expect(link).toMatch(/\/join\/[0-9a-f]{32}$/);
  await host.getByRole('button', { name: 'Copy link' }).click();
  await expect(host.getByText('Copied')).toBeVisible();
  expect(await host.evaluate(() => navigator.clipboard.readText())).toBe(link);
  await expectAccessible(host);

  const friend = await (await browser.newContext()).newPage();
  await friend.goto(link);
  await expect(friend.getByRole('heading', { level: 1, name: 'Aina invited you to Steamboat Night' })).toBeVisible();
  // Pasted into a chat, the link previews as what it is.
  expect(await friend.locator('head meta[property="og:description"]').getAttribute('content')).toMatch(/^Aina invited you to Steamboat Night · .+ · Haidilao SS15$/);
  await expectAccessible(friend);
  await friend.getByRole('link', { name: 'Sign in to answer' }).click();
  await friend.waitForURL(/\/signin\?next=%2Fjoin%2F/);
  await signIn(friend, uniqueEmail('friend'), 'Fariq');
  await expect(friend).toHaveURL(new URL(link).pathname);
  await friend.getByRole('button', { name: 'Going' }).click();
  await expect(friend).toHaveURL(eventUrl);
  await expect(friend.getByRole('heading', { level: 3, name: 'Going (2)' })).toBeVisible();
});

test('resetting the link turns the old one off', async ({ browser, page }) => {
  const host = await (await browser.newContext()).newPage();
  await newEventAsOrganiser(host);
  const old = await host.getByRole('textbox', { name: 'Invite link' }).inputValue();
  await host.getByText('Reset link', { exact: true }).click();
  await expect(host.getByText('Make a new link? The old one stops working. People already in stay.')).toBeVisible();
  await host.getByRole('button', { name: 'Make a new link' }).click();
  await expect(host.getByText('New link made. The old one no longer works.')).toBeVisible();
  expect(await host.getByRole('textbox', { name: 'Invite link' }).inputValue()).not.toBe(old);
  expect((await page.goto(old))?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: "This invite link doesn't work" })).toBeVisible();
});

test('the copy status stays in place, so screen readers announce Copied', async ({ page }) => {
  await newEventAsOrganiser(page);
  const status = page.locator('[data-copy-status]');
  await expect(status).toBeAttached();
  // A live region that only appears with its text is often not read out.
  expect(await status.evaluate(el => getComputedStyle(el).display)).not.toBe('none');
});

test('a reset that fails says so, and stays open to try again', async ({ page }) => {
  await newEventAsOrganiser(page);
  await page.getByText('Reset link', { exact: true }).click();
  // Point the form at an event that doesn't exist, so the reset is refused.
  const resetForm = page.locator('form', { has: page.getByRole('button', { name: 'Make a new link' }) });
  await resetForm.locator('input[name="eventId"]').evaluate(el => { (el as HTMLInputElement).value = 'nope'; });
  await page.getByRole('button', { name: 'Make a new link' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Something went wrong. Try again.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Make a new link' })).toBeVisible();
});
