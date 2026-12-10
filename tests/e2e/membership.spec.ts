import { test, expect } from '@playwright/test';
import { expectAccessible, invitedFriend, joinedFriend, newEventAsOrganiser } from './helpers';

/** Leaving an event, removing someone from it, and the event's Bills page. */

test('a friend leaves only after asking twice, and the event is gone for them', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const friend = await joinedFriend(browser, host, eventUrl, 'Fariq');
  // The organiser has no Leave button: they delete the event instead.
  await host.goto(eventUrl);
  await expect(host.getByText('Leave event')).toHaveCount(0);

  const sure = friend.getByRole('button', { name: "Yes, I'm sure. Leave" });
  await friend.getByText('Leave event', { exact: true }).click();
  await expect(friend.getByText('Leave Steamboat Night?', { exact: false })).toBeVisible();
  // One tap is not enough: the button that actually leaves isn't there yet.
  await expect(sure).toBeHidden();
  await expect(friend.getByRole('heading', { level: 3, name: /^Going \(/ })).toBeVisible();
  await expectAccessible(friend);

  await friend.getByText('Yes, leave', { exact: true }).click();
  await expect(sure).toBeVisible();
  await expectAccessible(friend);
  await sure.click();

  await expect(friend).toHaveURL(/\/events\?left=1$/);
  await expect(friend.getByRole('status')).toHaveText('You left the event.');
  await expect(friend.getByRole('link', { name: /Steamboat Night/ })).toHaveCount(0);
  expect((await friend.goto(eventUrl))?.status()).toBe(404);

  await host.goto(eventUrl);
  await expect(host.getByRole('heading', { level: 3, name: 'Going (1)' })).toBeVisible();
});

test("a friend who still owes can't leave, and is told why where the page lands", async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const friend = await joinedFriend(browser, host, eventUrl, 'Fariq');
  await host.goto(`${eventUrl}/bills/new`);
  await host.getByLabel('What it was').fill('Haidilao SS15');
  await host.getByLabel('Total').fill('100.00');
  await host.getByLabel('Equally').check();
  await host.getByRole('button', { name: 'Save bill' }).click();
  await host.getByRole('button', { name: 'Close bill' }).click();
  await expect(host.getByText('Closed', { exact: false }).first()).toBeVisible();

  await friend.goto(eventUrl);
  await friend.getByText('Leave event', { exact: true }).click();
  await friend.getByText('Yes, leave', { exact: true }).click();
  await friend.getByRole('button', { name: "Yes, I'm sure. Leave" }).click();
  // The page comes back at its top, so the reason is up there with the other notices, not down by the button.
  // Whole, not a sliver: a notice cut off at the edge of the screen reads as nothing having happened.
  const reason = friend.getByRole('alert').filter({ hasText: "You're still on a bill here" });
  await expect(reason).toBeInViewport({ ratio: 1 });
  await expectAccessible(friend);
  // They're still in the event.
  await expect(friend.getByRole('heading', { level: 3, name: /^Going \(/ })).toBeVisible();
  await expect(friend).not.toHaveURL(/left=1/);
});

test('the organiser removes a member, who then cannot come back through the link', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const friend = await joinedFriend(browser, host, eventUrl, 'Fariq');

  await host.goto(eventUrl);
  // The organiser can't remove themselves; each other member has a Remove.
  await expect(host.getByRole('button', { name: /^Remove/ })).toHaveCount(0);
  await host.getByText('Remove', { exact: true }).click();
  await expect(host.getByText("They won't be able to rejoin", { exact: false })).toBeVisible();
  await expectAccessible(host);
  await host.getByRole('button', { name: 'Remove Fariq' }).click();
  await expect(host.getByRole('status').filter({ hasText: 'Member removed.' })).toBeVisible();
  await expect(host.getByRole('heading', { level: 3, name: 'Going (1)' })).toBeVisible();

  expect((await friend.goto(eventUrl))?.status()).toBe(404);
  // The organiser's invite link: it shows the removed person they can't get back in.
  await host.goto(eventUrl);
  const link = await host.locator('[data-link-input]').inputValue();
  await friend.goto(new URL(link).pathname);
  await expect(friend.getByRole('heading', { name: "You can't join this event" })).toBeVisible();
  await expectAccessible(friend);
});

test("a friend who left comes back through the link; one who hasn't answered has no Leave", async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const friend = await joinedFriend(browser, host, eventUrl, 'Mei');
  const waiting = await invitedFriend(browser, host, eventUrl, 'Sam');
  await expect(waiting.getByText('Leave event')).toHaveCount(0);

  await friend.getByText('Leave event', { exact: true }).click();
  await friend.getByText('Yes, leave', { exact: true }).click();
  await friend.getByRole('button', { name: "Yes, I'm sure. Leave" }).click();
  await expect(friend).toHaveURL(/\/events\?left=1$/);

  await host.goto(eventUrl);
  const link = await host.locator('[data-link-input]').inputValue();
  await friend.goto(new URL(link).pathname);
  await friend.getByRole('button', { name: 'Maybe' }).click();
  await expect(friend).toHaveURL(eventUrl);
  await expect(friend.getByRole('heading', { level: 3, name: 'Maybe (1)' })).toBeVisible();
});

test("the event's Bills page shows its totals, what needs you and who still owes", async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  await joinedFriend(browser, host, eventUrl, 'Fariq');

  // No bills yet: no dashboard link, and the page itself says so.
  await host.goto(eventUrl);
  await expect(host.getByRole('link', { name: 'Bills dashboard' })).toHaveCount(0);
  await host.goto(`${eventUrl}/bills`);
  await expect(host.getByRole('heading', { level: 1, name: 'Bills' })).toBeVisible();
  await expect(host.getByText('No bills yet. Add one when someone pays.')).toBeVisible();

  await host.goto(`${eventUrl}/bills/new`);
  await host.getByLabel('What it was').fill('Haidilao SS15');
  await host.getByLabel('Total').fill('100.00');
  await host.getByLabel('Equally').check();
  await host.getByRole('button', { name: 'Save bill' }).click();
  await expect(host.getByRole('heading', { level: 1, name: 'Haidilao SS15' })).toBeVisible();
  await host.getByRole('button', { name: 'Close bill' }).click();
  await expect(host.getByText('Closed', { exact: false }).first()).toBeVisible();

  await host.goto(eventUrl);
  await host.getByRole('link', { name: 'Bills dashboard' }).click();
  await expect(host.getByRole('heading', { level: 1, name: 'Bills' })).toBeVisible();
  const stats = host.locator('.bill-stats');
  await expect(stats).toContainText('Total spent');
  await expect(stats).toContainText('RM 100.00');
  await expect(stats).toContainText('Owed to you');
  await expect(stats).toContainText('RM 50.00');
  await expect(host.getByRole('heading', { level: 2, name: 'To sort out' })).toBeVisible();
  await expect(host.getByText('Fariq owes you RM 50.00')).toBeVisible();
  await expect(host.getByRole('heading', { level: 2, name: 'All bills' })).toBeVisible();
  await expectAccessible(host);

  // A bill leads to its own page, and back leads here.
  await host.getByRole('list').last().getByRole('link', { name: /Haidilao SS15/ }).click();
  await expect(host.getByRole('heading', { level: 1, name: 'Haidilao SS15' })).toBeVisible();
});

// Review #19: an organiser could only delete the event, so nobody could take it over.
test('the organiser hands the event to a member who is going, and stays in it as a member', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host, 'Aina');
  // On their own there is nobody to hand it to.
  await expect(host.getByText('Hand over organising', { exact: true })).toHaveCount(0);

  const friend = await joinedFriend(browser, host, eventUrl, 'Fariq');
  await host.goto(eventUrl);
  await host.getByText('Hand over organising', { exact: true }).click();
  await expect(host.getByText(/They become its organiser/)).toBeVisible();
  await expectAccessible(host);
  await host.getByLabel('Who takes over').selectOption({ label: 'Fariq' });
  await host.getByRole('button', { name: 'Hand over' }).click();

  // Aina is a member now, and says so; the organiser's tools are Fariq's.
  await expect(host.getByRole('status').filter({ hasText: "You handed Steamboat Night to Fariq. You're still in it, as a member." })).toBeVisible();
  await expect(host.getByRole('link', { name: 'Edit event' })).toHaveCount(0);
  await expect(host.getByText('Delete event', { exact: true })).toHaveCount(0);
  await expect(host.getByText('Hand over organising', { exact: true })).toHaveCount(0);
  await expect(host.getByText('Leave event', { exact: true })).toBeVisible();
  await expect(host.getByRole('heading', { level: 3, name: 'Going (2)' })).toBeVisible();

  await friend.goto(eventUrl);
  await expect(friend.getByRole('link', { name: 'Edit event' })).toBeVisible();
  await expect(friend.getByText('Delete event', { exact: true })).toBeVisible();
  await expect(friend.locator('.member-list li', { hasText: 'Fariq' }).locator('.tag')).toHaveText('Organiser');
  await expect(friend.locator('.member-list li', { hasText: 'Aina' }).locator('.tag')).toHaveCount(0);
  await friend.goto('/notifications');
  await expect(friend.getByText('Aina made you the organiser of Steamboat Night.')).toBeVisible();
  await host.goto('/notifications?mine=1');
  await expect(host.getByText('You made Fariq the organiser of Steamboat Night.')).toBeVisible();
});
