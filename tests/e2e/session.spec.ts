import { test, expect } from '@playwright/test';
import { ageSession, signIn, uniqueEmail } from './helpers';

const SESSION_COOKIE = 'better-auth.session_token';
const DAY = 86_400_000;

// Sessions last 30 days and renew while in use (spec §8). The renewal has to reach the browser as a
// fresh cookie, or a daily user is still signed out 30 days after first signing in.
test('a session in use is renewed in the browser', async ({ page, context }) => {
  const email = uniqueEmail('renew');
  await signIn(page, email, 'Rene');

  // Make both sides look 29 days old: the server's record, and the cookie the browser holds.
  await ageSession(email);
  const [token] = (await context.cookies()).filter(c => c.name === SESSION_COOKIE);
  await context.addCookies([{ ...token, expires: Math.floor((Date.now() + DAY) / 1000) }]);

  await page.goto('/account');
  await expect(page.getByRole('heading', { level: 1, name: 'Account' })).toBeVisible();

  const [renewed] = (await context.cookies()).filter(c => c.name === SESSION_COOKIE);
  expect(renewed.expires * 1000 - Date.now()).toBeGreaterThan(29 * DAY);
});

// Someone handing a shared phone on has to know when they are still signed in.
test("Sign out says so when it couldn't, and works the second time", async ({ page, context }) => {
  await signIn(page, uniqueEmail('stay'), 'Stay');
  await page.goto('/account');
  await context.setOffline(true);
  const signOut = page.getByRole('button', { name: 'Sign out' });
  await signOut.click();
  await expect(page.getByRole('alert').filter({ hasText: "You're still signed in. Check your connection and try again." })).toBeVisible();
  await expect(page).toHaveURL('/account');
  await context.setOffline(false);
  await signOut.click();
  await page.waitForURL(url => !url.pathname.startsWith('/account'));
  await page.goto('/account');
  await expect(page).toHaveURL(/\/signin/);
});

// Review U2: after Sign out, the browser's Back button must not bring the Account page back with the person's name and
// email. The page can only be kept in the browser's memory if the server allows it to be kept.
test('Back after signing out does not show the signed-in page again', async ({ page }) => {
  const email = uniqueEmail('back');
  await signIn(page, email, 'Backa');
  const account = await page.goto('/account');
  expect(account?.headers()['cache-control']).toContain('no-store');
  await expect(page.getByText(`Signed in as Backa · ${email}`)).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL(url => !url.pathname.startsWith('/account'));
  await page.goBack();
  // Back asks the server again: signed out, it sends the person to sign in.
  await expect(page).toHaveURL(/\/signin/);
  await expect(page.getByText(email)).toHaveCount(0);
});
