import { test, expect } from '@playwright/test';
import { expectAccessible, invitedFriend, joinedFriend, newEventAsOrganiser } from './helpers';

test('a friend answers Maybe, then Going, and the organiser sees the groups', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const friend = await invitedFriend(browser, host, eventUrl, 'Fariq');
  // Before answering, only the basics and the answer buttons show.
  await expect(friend.getByRole('heading', { level: 2, name: 'Members' })).toHaveCount(0);
  await expectAccessible(friend);
  await friend.getByRole('button', { name: 'Maybe' }).click();
  await expect(friend.getByRole('button', { name: 'Maybe' })).toHaveAttribute('aria-pressed', 'true');
  await expect(friend.getByRole('heading', { level: 3, name: 'Maybe (1)' })).toBeVisible();
  await expectAccessible(friend);
  await friend.getByRole('button', { name: 'Going' }).click();
  await expect(friend.getByRole('button', { name: 'Going' })).toHaveAttribute('aria-pressed', 'true');
  await host.goto(eventUrl);
  await expect(host.getByRole('heading', { level: 3, name: 'Going (2)' })).toBeVisible();
  await expect(host.getByText("You're organising")).toBeVisible();
  await host.goto('/');
  await expect(host.getByRole('region', { name: 'Coming up' })).toContainText('2 going');
  await expect(host.getByRole('region', { name: 'Coming up' })).toContainText('Organiser');
});

test("a Maybe member who isn't on a bill is told how to get on it", async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const friend = await invitedFriend(browser, host, eventUrl, 'Mei');
  await friend.getByRole('button', { name: 'Maybe' }).click();
  await expect(friend.getByRole('button', { name: 'Maybe' })).toHaveAttribute('aria-pressed', 'true');
  await host.goto(eventUrl);
  await host.getByRole('link', { name: 'Add a bill' }).click();
  await host.getByLabel('What it was').fill('Haidilao SS15');
  await host.getByLabel('Total').fill('275.50');
  await host.getByRole('button', { name: 'Save bill' }).click();
  await expect(host.getByRole('heading', { level: 1, name: 'Haidilao SS15' })).toBeVisible();
  await friend.goto(host.url());
  await expect(friend.getByText("You're not on this bill. If you were there, change your answer to Going.")).toBeVisible();
  await expect(friend.getByLabel('Your meal')).toHaveCount(0);
});

test('Add a bill offers only the people going as the payer', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  await joinedFriend(browser, host, eventUrl, 'Fariq');
  const mei = await invitedFriend(browser, host, eventUrl, 'Mei');
  await mei.getByRole('button', { name: 'Maybe' }).click();
  await expect(mei.getByRole('button', { name: 'Maybe' })).toHaveAttribute('aria-pressed', 'true');
  await host.goto(`${eventUrl}/bills/new`);
  await expect(host.getByLabel('Paid by').locator('option')).toHaveText(['Aina', 'Fariq']);
});

test('the organiser gets the list of who hasn\'t answered, and everyone else the count', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const friend = await joinedFriend(browser, host, eventUrl, 'Fariq');
  await host.goto(eventUrl);
  await host.getByLabel('Email addresses').fill('not-yet@example.com');
  await host.getByRole('button', { name: 'Send invitations' }).click();
  await expect(host.getByRole('status')).toHaveText('1 invited');
  await expect(host.getByRole('heading', { level: 3, name: 'Not answered yet' })).toBeVisible();
  await expect(host.getByText('1 more invited')).toHaveCount(0);
  await friend.goto(eventUrl);
  await expect(friend.getByText('1 more invited')).toBeVisible();
});

test('a refused answer is explained instead of silently ignored', async ({ page }) => {
  const eventUrl = await newEventAsOrganiser(page);
  // The organiser has no answer buttons; a hand-made post is refused, and the page says why.
  await page.evaluate(() => {
    const form = Object.assign(document.createElement('form'), { method: 'POST', action: `${location.pathname}?_action=events.answer` });
    const eventId = location.pathname.split('/')[2];
    for (const [name, value] of [['eventId', eventId], ['answer', 'declined']]) {
      form.append(Object.assign(document.createElement('input'), { type: 'hidden', name, value }));
    }
    document.body.append(form);
    form.submit();
  });
  await expect(page.getByRole('alert')).toHaveText("You're organising, so you're always going.");
  await expect(page).toHaveURL(new RegExp(`^${eventUrl}`));
});
