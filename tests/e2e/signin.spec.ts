import { test, expect } from '@playwright/test';
import { codeFor, uniqueEmail, ageEmailLog, resetRateLimits, signIn, expectAccessible } from './helpers';

test.beforeEach(async () => { await resetRateLimits(); });

test('a signed-out visitor is sent to sign in', async ({ page }) => {
  await page.goto('/account');
  await expect(page).toHaveURL('/signin?next=%2Faccount');
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in to Kabooom' })).toBeVisible();
});

test('signs in with an emailed code, even typed untidily, and picks a name', async ({ page }) => {
  const email = uniqueEmail('new');
  await page.goto('/signin');
  await page.getByLabel('Email').fill(`  ${email.toUpperCase()} `);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByText(`We sent a code to ${email}`)).toBeVisible();

  const code = await codeFor(email);
  // As soon as six digits are in, however they were typed, it signs in: no tap on Sign in.
  await page.getByLabel('6-digit code').fill(`${code.slice(0, 3)} ${code.slice(3)}`);

  await expect(page).toHaveURL('/welcome?next=%2F');
  await expect(page.getByRole('heading', { level: 1, name: 'What should we call you?' })).toBeVisible();
  await page.getByLabel('Display name').fill('Nadia');
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { level: 1, name: /^Hi, / })).toBeVisible();
  await expect(page.getByText('Nothing planned yet.')).toBeVisible();
});

test('a returning user skips the name step and lands where they were going', async ({ page, context }) => {
  const email = uniqueEmail('back');
  await signIn(page, email, 'Farid');
  await context.clearCookies();
  await ageEmailLog('2 minutes');
  await page.goto('/account');
  await signIn(page, email);
  await expect(page).toHaveURL('/account');
});

// With no signal the page used to say nothing at all, at either step.
test("says so when Kabooom can't be reached, and carries on once it can", async ({ page, context }) => {
  const email = uniqueEmail('nosignal');
  const noSignal = page.getByRole('alert').filter({ hasText: "Couldn't reach Kabooom. Check your connection and try again." });
  await page.goto('/signin');
  await page.getByLabel('Email').fill(email);
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(noSignal).toBeVisible();
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Send code' }).click();
  const code = await codeFor(email);
  await context.setOffline(true);
  await page.getByLabel('6-digit code').fill(code);
  await expect(noSignal).toBeVisible();
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/welcome/);
});

test('a wrong code is explained, is not sent again by itself, and the right one still works', async ({ page }) => {
  const email = uniqueEmail('wrong');
  // Each try at a code, as the browser sends it.
  const tries: string[] = [];
  page.on('request', request => { if (request.url().includes('/api/auth/sign-in/email-otp')) tries.push(request.url()); });
  await page.goto('/signin');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  const code = await codeFor(email);
  const box = page.getByLabel('6-digit code');
  const wrong = code === '000000' ? '111111' : '000000';
  await box.fill(wrong);
  await expect(page.getByRole('alert')).toHaveText("That code isn't right. Use the newest code we sent and try again.");
  expect(tries).toHaveLength(1);
  // Each code allows three tries: the one just refused is not sent again by itself, typed however.
  await box.fill('');
  await box.fill(`${wrong.slice(0, 3)} ${wrong.slice(3)}`);
  await page.waitForTimeout(500);
  expect(tries).toHaveLength(1);
  await box.fill(code);
  await expect(page).toHaveURL(/\/welcome/);
  expect(tries).toHaveLength(2);
});

test('seven digits are never cut to six and sent by themselves; taking one off sends the code', async ({ page }) => {
  const email = uniqueEmail('seven');
  const tries: string[] = [];
  page.on('request', request => { if (request.url().includes('/api/auth/sign-in/email-otp')) tries.push(request.url()); });
  await page.goto('/signin');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  const code = await codeFor(email);
  await page.getByLabel('6-digit code').fill(`${code}7`);
  await page.waitForTimeout(500);
  expect(tries).toHaveLength(0);
  await expect(page).toHaveURL(/\/signin/);
  await page.getByLabel('6-digit code').press('Backspace');
  await expect(page).toHaveURL(/\/welcome/);
});

test('the code step offers a new code after a minute and a way back', async ({ page }) => {
  const email = uniqueEmail('step');
  await page.goto('/signin');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  const resend = page.locator('[data-auth="resend"]');
  await expect(resend).toBeDisabled();
  await expect(resend).toContainText('Send a new code in');
  await page.getByRole('button', { name: 'Use a different email' }).click();
  await expect(page.getByLabel('Email')).toHaveValue(email);
  await expect(page.getByRole('button', { name: 'Send code' })).toBeVisible();
});

test('an invalid email is explained', async ({ page }) => {
  await page.goto('/signin');
  await page.getByLabel('Email').evaluate((el: HTMLInputElement) => { el.type = 'text'; });
  await page.getByLabel('Email').fill('not-an-email');
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByRole('alert')).toHaveText('Enter a valid email address.');
});

test('Google sign-in is hidden until it is configured, and a failed attempt is explained', async ({ page }) => {
  await page.goto('/signin');
  await expect(page.locator('[data-auth="google"]')).toHaveCount(0);
  await page.goto('/signin?error=google');
  await expect(page.getByRole('alert')).toHaveText("Google sign-in didn't finish. Try again.");
});

test('a name of only spaces is refused', async ({ page }) => {
  await signIn(page, uniqueEmail('blank'));
  await page.getByLabel('Display name').fill('   ');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Enter a name.')).toBeVisible();
  await expect(page).toHaveURL(/\/welcome/);
});

test('sign-in and welcome pass the accessibility scan', async ({ page }) => {
  await page.goto('/signin');
  await expectAccessible(page);
  const email = uniqueEmail('a11y');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByLabel('6-digit code')).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel('6-digit code').fill(await codeFor(email));
  await expect(page).toHaveURL(/\/welcome/);
  await expectAccessible(page);
});
