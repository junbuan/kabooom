import { test, expect } from '@playwright/test';
import { expectAccessible, joinedFriend, moveEventToPast, newEventAsOrganiser } from './helpers';

/** The link to an event's photos: added by the organiser once it is over, opened by everyone in it. */

test('the organiser adds a link to the photos once the event is over, and everyone can open it', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
  // Not yet over: nothing about photos on the page.
  await aina.goto(eventUrl);
  await expect(aina.getByRole('heading', { level: 2, name: 'Photos' })).toHaveCount(0);

  await moveEventToPast(new URL(eventUrl).pathname.split('/').pop()!);
  await aina.goto(eventUrl);
  const photos = aina.getByRole('region', { name: 'Photos' });
  await photos.getByText('Add a link to the photos', { exact: true }).click();
  // Something that is not a web address is refused beside the box, and what was typed stays.
  await photos.getByLabel('Link to the photos').fill('javascript:alert(1)');
  await photos.getByRole('button', { name: 'Save link' }).click();
  await expect(photos.getByText("That doesn't look like a web address. Paste the link to the photos.")).toBeVisible();
  await expect(photos.getByLabel('Link to the photos')).toHaveValue('javascript:alert(1)');
  await expectAccessible(aina);
  await photos.getByLabel('Link to the photos').fill('photos.app.goo.gl/abc123');
  await photos.getByRole('button', { name: 'Save link' }).click();
  await expect(aina.getByRole('status').filter({ hasText: 'Link saved. Everyone in the event has been told.' })).toBeVisible();
  const open = aina.getByRole('link', { name: 'Open the photos' });
  await expect(open).toHaveAttribute('href', 'https://photos.app.goo.gl/abc123');
  await expect(open).toHaveAttribute('target', '_blank');
  await expect(open).toHaveAttribute('rel', 'noopener noreferrer nofollow');
  await expect(aina.getByText('on photos.app.goo.gl')).toBeVisible();

  // Fariq opens it from the page, has it in Notifications, and cannot change it.
  await fariq.goto(eventUrl);
  await expect(fariq.getByRole('link', { name: 'Open the photos' })).toHaveAttribute('href', 'https://photos.app.goo.gl/abc123');
  await expect(fariq.getByText('Add a link to the photos')).toHaveCount(0);
  await expect(fariq.getByText('Change the link')).toHaveCount(0);
  await fariq.goto('/notifications');
  await expect(fariq.getByRole('region', { name: 'Recent' })).toContainText('Aina added a link to the photos of Steamboat Night.');

  // The organiser can remove it.
  await aina.goto(eventUrl);
  await photos.getByText('Change the link', { exact: true }).click();
  await photos.getByLabel('Link to the photos').fill('');
  await photos.getByRole('button', { name: 'Save link' }).click();
  await expect(aina.getByRole('status').filter({ hasText: 'Link removed.' })).toBeVisible();
  await expect(aina.getByRole('link', { name: 'Open the photos' })).toHaveCount(0);
});
