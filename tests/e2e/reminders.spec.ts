import { test, expect } from '@playwright/test';
import { AINA, expectAccessible, joinedFriend, newEventAsOrganiser } from './helpers';

/** Payment reminders (spec §6.4). */

test('the daily job needs its secret', async ({ request }) => {
  expect((await request.get('/api/cron/reminders')).status()).toBe(401);
  expect((await request.get('/api/cron/reminders', { headers: { Authorization: 'Bearer wrong-secret' } })).status()).toBe(401);
  const ok = await request.get('/api/cron/reminders', { headers: { Authorization: 'Bearer test-cron-secret' } });
  expect(ok.status()).toBe(200);
  // The same daily job also takes people who said Can't go off events whose day has come.
  expect(await ok.json()).toEqual({ emails: expect.any(Number), shares: expect.any(Number), removed: expect.any(Number) });
});

test("the payer reminds someone who hasn't paid, once a day", async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host, 'Aina');
  await joinedFriend(browser, host, eventUrl, 'Fariq');
  await host.goto(eventUrl);
  await host.getByRole('link', { name: 'Add a bill' }).click();
  await host.getByLabel('What it was').fill('Boba run');
  await host.getByLabel('Total').fill('20.00');
  await host.getByLabel('Equally').check();
  await host.getByRole('button', { name: 'Save bill' }).click();
  await host.getByRole('button', { name: 'Close bill' }).click();
  await expect(host.getByText('Fariq RM 10.00')).toBeVisible();
  // Only people who still owe can be reminded: not the payer, who paid with the bill. (Remind everyone unpaid is one button for all.)
  await expect(host.getByRole('button', { name: /^Remind (?!everyone)/ })).toHaveCount(1);
  await expect(host.getByRole('button', { name: 'Remind everyone unpaid' })).toBeVisible();
  await host.getByRole('button', { name: 'Remind Fariq' }).click();
  await expect(host.getByRole('status')).toHaveText('Reminder sent.');
  await expectAccessible(host);
  await host.getByRole('button', { name: 'Remind Fariq' }).click();
  await expect(host.getByRole('alert')).toHaveText('Reminded today. You can remind again tomorrow.');
});

test.describe('the Account page', () => {
  test.use({ storageState: AINA });

  test('turns automatic reminders off and on', async ({ page }) => {
    await page.goto('/account');
    // Two settings read On or Off now; this one is Automatic reminders.
    const reminders = page.locator('.profile-row', { hasText: 'Automatic reminders' });
    await expect(reminders).toContainText('On');
    await page.getByRole('link', { name: 'Edit profile' }).click();
    const box = page.getByLabel('Email me automatic reminders about money I owe');
    await expect(box).toBeChecked();
    await box.uncheck();
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status')).toHaveText('Saved.');
    await expect(reminders).toContainText('Off');
    await expectAccessible(page);
    await page.getByRole('link', { name: 'Edit profile' }).click();
    await expect(page.getByLabel('Email me automatic reminders about money I owe')).not.toBeChecked();
    await page.getByLabel('Email me automatic reminders about money I owe').check();
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status')).toHaveText('Saved.');
    await expect(reminders).toContainText('On');
  });
});
