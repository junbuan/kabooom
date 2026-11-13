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
