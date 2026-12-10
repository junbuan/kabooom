import { test, expect, type Page } from '@playwright/test';
import { expectAccessible, joinedFriend, mailArrives, mailsTo, newEventAsOrganiser } from './helpers';

/** Telling people when something changes (review #1): in their Notifications, and by email unless they have turned it off. */

const log = (page: Page) => page.getByRole('region', { name: 'Recent' });

/** The organiser's event, and a friend who has joined it with an address the test knows. */
async function eventWithFriend(browser: import('@playwright/test').Browser) {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host, 'Aina');
  const friend = await joinedFriend(browser, host, eventUrl, 'Fariq');
  // The friend's address is the one the invitation went to, found from their account page.
  await friend.goto('/account');
  const email = (await friend.getByText(/^Signed in as Fariq · /).textContent())!.split(' · ')[1];
  return { host, friend, eventUrl, email };
}

test('a change to the place reaches a friend in Notifications and by email, and not the organiser who made it', async ({ browser }) => {
  const { host, friend, eventUrl, email } = await eventWithFriend(browser);
  await host.goto(`${eventUrl}/edit`);
  await host.getByLabel('Place').fill('Sunway Pyramid');
  await host.getByRole('button', { name: 'Save changes' }).click();
  await expect(host).toHaveURL(eventUrl);

  await friend.goto('/notifications');
  await expect(log(friend)).toContainText('Aina changed Steamboat Night: place Haidilao SS15 → Sunway Pyramid.');
  // Looked at, so no longer new.
  await expect(friend.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Notifications/ })).not.toHaveAttribute('data-unread');

  const mail = await mailArrives(email, 'Steamboat Night changed');
  expect(mail.text).toContain('Aina changed Steamboat Night.');
  expect(mail.text).toContain('Place: Haidilao SS15 → Sunway Pyramid');
  expect(mail.text).toContain(`${eventUrl}`);
  expect(mail.text).toContain('Turn these emails off on your Account page');
  // Aina made the change herself, so she is told nothing about it.
  const ainaEmail = (await (async () => { await host.goto('/account'); return host.getByText(/^Signed in as Aina · /).textContent(); })())!.split(' · ')[1];
  expect(await mailsTo(ainaEmail, 'changed')).toEqual([]);
});

test('a change to the plan alone is in Notifications but is not emailed', async ({ browser }) => {
  const { host, friend, eventUrl, email } = await eventWithFriend(browser);
  await host.goto(`${eventUrl}/edit`);
  await host.getByLabel('Plan').fill('Bring snacks');
  await host.getByRole('button', { name: 'Save changes' }).click();
  await expect(host).toHaveURL(eventUrl);
  await friend.goto('/notifications');
  await expect(log(friend)).toContainText('plan updated');
  expect(await mailsTo(email, 'changed')).toEqual([]);
});

test('turning the emails off on the Account page stops them, and the page says so', async ({ browser }) => {
  const { host, friend, eventUrl, email } = await eventWithFriend(browser);
  await friend.goto('/account');
  await expect(friend.getByText('Emails about changes', { exact: true })).toBeVisible();
  await expect(friend.locator('.profile-row', { hasText: 'Emails about changes' })).toContainText('On');
  await friend.getByRole('link', { name: 'Edit profile' }).click();
  await expect(friend.getByRole('heading', { level: 1, name: 'Edit profile' })).toBeVisible();
  await expectAccessible(friend);
  await friend.getByLabel('Email me when something about my events changes').uncheck();
  await friend.getByRole('button', { name: 'Save' }).click();
  await expect(friend.getByText('Saved.')).toBeVisible();
  await expect(friend.locator('.profile-row', { hasText: 'Emails about changes' })).toContainText('Off');

  await host.goto(`${eventUrl}/edit`);
  await host.getByLabel('Place').fill('Sunway Pyramid');
  await host.getByRole('button', { name: 'Save changes' }).click();
  await expect(host).toHaveURL(eventUrl);
  // Still in Notifications: only the email is off.
  await friend.goto('/notifications');
  await expect(log(friend)).toContainText('place Haidilao SS15 → Sunway Pyramid');
  expect(await mailsTo(email, 'changed')).toEqual([]);
  // And it can be turned back on.
  await friend.goto('/account/edit');
  await friend.getByLabel('Email me when something about my events changes').check();
  await friend.getByRole('button', { name: 'Save' }).click();
  await expect(friend.locator('.profile-row', { hasText: 'Emails about changes' })).toContainText('On');
});

test('a date picked, and a bill closed, are told to the people they concern', async ({ browser }) => {
  const { host, friend, eventUrl, email } = await eventWithFriend(browser);
  const tomorrow = (n: number) => new Date(Date.now() + (8 + n * 24) * 3_600_000).toISOString().slice(0, 10);
  await host.goto(eventUrl);
  await host.getByText('Vote on the date', { exact: true }).click();
  await host.getByLabel('Start date').fill(tomorrow(70));
  await host.getByRole('button', { name: 'Add a date' }).click();
  // Picking ends the vote, so it asks first.
  await host.getByText('Pick this date', { exact: true }).click();
  await host.getByRole('button', { name: 'Yes, pick it' }).click();
  await expect(host.getByText(/^Date set to /)).toBeVisible();
  const picked = await mailArrives(email, 'the date is');
  expect(picked.text).toContain('Aina picked the date for Steamboat Night.');

  await host.getByRole('link', { name: 'Add a bill' }).click();
  await host.getByLabel('What it was').fill('Boba run');
  await host.getByLabel('Total').fill('20.00');
  await host.getByLabel('Equally').check();
  await host.getByRole('button', { name: 'Save bill' }).click();
  await host.getByRole('button', { name: 'Close bill' }).click();
  await expect(host.getByRole('button', { name: 'Reopen bill' })).toBeVisible();
  const closed = await mailArrives(email, 'Boba run: you owe RM 10.00');
  expect(closed.text).toContain('You owe Aina RM 10.00.');

  // Saying they've paid tells the payer; the friend, who did it, hears nothing about it.
  await friend.goto(host.url());
  await friend.getByRole('button', { name: "I've paid" }).click();
  await expect(friend.getByText('Waiting for Aina to confirm')).toBeVisible();
  await host.goto('/account');
  const ainaEmail = (await host.getByText(/^Signed in as Aina · /).textContent())!.split(' · ')[1];
  const said = await mailArrives(ainaEmail, "says they've paid RM 10.00");
  expect(said.text).toContain("Fariq says they've paid RM 10.00 for Boba run.");
  expect(await mailsTo(email, "says they've paid")).toEqual([]);
});
