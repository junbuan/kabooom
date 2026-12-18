import { test, expect, type Page } from '@playwright/test';
import { expectAccessible, joinedFriend, newEventAsOrganiser } from './helpers';

/** Mute one event: its emails and new-notification dots stop, for the one who asked; it still shows in Notifications. */

const recent = (page: Page) => page.getByRole('region', { name: 'Recent' });
const bell = (page: Page) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Alerts/ });

async function changePlace(organiser: Page, eventUrl: string, place: string): Promise<void> {
  await organiser.goto(`${eventUrl}/edit`);
  await organiser.getByLabel('Place').fill(place);
  await organiser.getByRole('button', { name: 'Save changes' }).click();
  await expect(organiser.getByRole('heading', { level: 1, name: 'Steamboat Night' })).toBeVisible();
}

// Quick wins: the emails that muting stops link to the event page at its Mute button (`#mute`); opening that link mutes nothing.
test('the link in an email lands on the Mute button, and opening it mutes nothing', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina);
  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
  await fariq.goto(`${eventUrl}#mute`);
  const button = fariq.locator('form#mute').getByRole('button', { name: 'Mute this event' });
  await expect(button).toBeInViewport();
  await expect(fariq.locator('.tile-tags')).toHaveCount(0);
});

test('a member mutes and unmutes an event, and it says which it is', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina);
  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
  await fariq.goto(eventUrl);

  // Before: what muting does is said above the button.
  await expect(fariq.getByText('Mute it to stop its emails and new-notification dots.')).toBeVisible();
  await expect(fariq.locator('.tile-tags')).toHaveCount(0);
  await fariq.getByRole('button', { name: 'Mute this event' }).click();
  await expect(fariq.getByRole('status').filter({ hasText: 'Event muted.' })).toBeVisible();
  await expect(fariq.locator('.tile-tags').getByText('Muted', { exact: true })).toBeVisible();
  await expect(fariq.getByText("You've muted this event: no emails or new-notification dots for it, not even the day-before reminder.")).toBeVisible();
  await expectAccessible(fariq);
  // It's Fariq's own switch: the organiser's page shows nothing muted.
  await aina.goto(eventUrl);
  await expect(aina.getByRole('button', { name: 'Mute this event' })).toBeVisible();
  await expect(aina.locator('.tile-tags')).toHaveCount(0);

  await fariq.reload();
  await fariq.getByRole('button', { name: 'Unmute this event' }).click();
  await expect(fariq.getByRole('status').filter({ hasText: "Event unmuted. You'll hear about it again." })).toBeVisible();
  await expect(fariq.locator('.tile-tags')).toHaveCount(0);
  await expect(fariq.getByRole('button', { name: 'Mute this event' })).toBeVisible();
});

test('what happens in a muted event is listed in Notifications but not counted as new', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina);
  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
  const mei = await joinedFriend(browser, aina, eventUrl, 'Mei');
  await fariq.goto(eventUrl);
  await fariq.getByRole('button', { name: 'Mute this event' }).click();
  await expect(fariq.getByRole('button', { name: 'Unmute this event' })).toBeVisible();

  await changePlace(aina, eventUrl, 'Sunway Pyramid');

  // Mei, who did not mute it, has a new notification, with the dot and the count.
  await mei.goto('/notifications');
  await expect(recent(mei).locator('.notif[data-unread]')).toHaveCount(1);
  await expect(recent(mei)).toContainText('Aina changed Steamboat Night: place');
  // Fariq has the line, but it is not new, and the nav does not count it.
  await fariq.goto('/notifications');
  await expect(recent(fariq)).toContainText('Aina changed Steamboat Night: place');
  await expect(recent(fariq).locator('.notif[data-unread]')).toHaveCount(0);
  await expect(bell(fariq)).not.toHaveAttribute('data-unread');
});

// Without script the switch is a plain form, and it lands on the event again.
test.describe('without JavaScript', () => {
  test('the switch works as a form', async ({ browser }) => {
    const aina = await (await browser.newContext()).newPage();
    const eventUrl = await newEventAsOrganiser(aina);
    const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
    // The same person, in a page that runs no script (set here, not for the whole test, so signing in above can use it).
    const plain = await (await browser.newContext({ javaScriptEnabled: false, storageState: await fariq.context().storageState() })).newPage();
    await plain.goto(eventUrl);
    await plain.getByRole('button', { name: 'Mute this event' }).click();
    await expect(plain.getByRole('button', { name: 'Unmute this event' })).toBeVisible();
    await expect(plain.getByRole('status').filter({ hasText: 'Event muted.' })).toBeVisible();
  });
});
