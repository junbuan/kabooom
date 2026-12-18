import { test, expect } from '@playwright/test';
import { expectAccessible, joinedFriend, newEventAsOrganiser, signIn, uniqueEmail } from './helpers';

// Review #19: there was no way to leave Kabooom.

test('someone with nothing in the way deletes their account after asking twice, and is signed out everywhere', async ({ page }) => {
  const email = uniqueEmail('leaving');
  await signIn(page, email, 'Dana');
  await page.goto('/account');
  await expect(page.getByRole('heading', { level: 2, name: 'Delete account' })).toBeVisible();
  await expect(page.getByText('Not yet, though:')).toHaveCount(0);
  await expectAccessible(page);

  // Two questions, then the button that does it: a slip of the thumb deletes nothing.
  await page.getByText('Delete account', { exact: true }).last().click();
  await expect(page.getByText('Delete your account for good?')).toBeVisible();
  await expect(page.getByRole('button', { name: /Delete my account/ })).toBeHidden();
  await page.getByText('Yes, delete it', { exact: true }).click();
  await expect(page.getByText("Are you sure? You won't be able to get it back.")).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: "Yes, I'm sure. Delete my account" }).click();

  await expect(page).toHaveURL(/\/\?accountDeleted=1$/);
  await expect(page.getByRole('status')).toHaveText("Your account has been deleted. You're signed out everywhere.");
  await page.goto('/account');
  await expect(page).toHaveURL(/\/signin\?next=%2Faccount/);

  // The same address starts again from nothing: it asks for a name, and has no events.
  await signIn(page, email, 'Dana again');
  await page.goto('/account');
  await expect(page.getByText(`Signed in as Dana again · ${email}`)).toBeVisible();
  await page.goto('/');
  await expect(page.getByText('Nothing planned yet.')).toBeVisible();
});

test('an organiser with people in their event is told what to do first, and can delete once it is handed over', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host, 'Aina');
  await joinedFriend(browser, host, eventUrl, 'Fariq');

  await host.goto('/account');
  await expect(host.getByText('Not yet, though:')).toBeVisible();
  await expect(host.getByText(/You organise this event with other people in it\. Hand it over to someone else, or delete it\./)).toBeVisible();
  await expect(host.locator('.delete-blockers').getByRole('link', { name: 'Steamboat Night' })).toHaveAttribute('href', new URL(eventUrl).pathname);
  // Nothing to press while something is in the way.
  await expect(host.getByText('Yes, delete it', { exact: true })).toHaveCount(0);
  await expect(host.locator('summary', { hasText: 'Delete account' })).toHaveCount(0);
  await expectAccessible(host);

  // Handing the event over clears it.
  await host.locator('.delete-blockers').getByRole('link', { name: 'Steamboat Night' }).click();
  await host.getByText('Hand over organising', { exact: true }).click();
  await host.getByLabel('Who takes over').selectOption({ label: 'Fariq' });
  await host.getByRole('button', { name: 'Hand over' }).click();
  await expect(host.getByRole('status').filter({ hasText: 'You handed Steamboat Night to Fariq' })).toBeVisible();
  await host.goto('/account');
  await expect(host.getByText('Not yet, though:')).toHaveCount(0);
  await expect(host.locator('summary', { hasText: 'Delete account' })).toBeVisible();
});
