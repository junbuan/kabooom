import { test, expect } from '@playwright/test';
import { daysAhead, expectAccessible, joinedFriend, newEventAsOrganiser, writtenWhen } from './helpers';

/** Getting to an event and putting it in a calendar: more than one map, a copyable address, and Google Calendar. */

test('a member can open the place in other maps, copy the address, and add the event to Google Calendar', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
  await fariq.goto(eventUrl);

  const calendar = fariq.getByRole('link', { name: 'Google Calendar' });
  await expect(calendar).toBeVisible();
  const link = new URL((await calendar.getAttribute('href')) ?? '');
  expect(link.origin + link.pathname).toBe('https://calendar.google.com/calendar/render');
  expect(link.searchParams.get('text')).toBe('Steamboat Night');
  expect(link.searchParams.get('location')).toBe('Haidilao SS15');
  expect(link.searchParams.get('dates')).toMatch(/^\d{8}T\d{6}Z\/\d{8}T\d{6}Z$/);
  expect(link.searchParams.get('details')).toContain(`/events/${new URL(eventUrl).pathname.split('/').pop()}`);
  await expect(calendar).toHaveAttribute('target', '_blank');
  await expect(calendar).toHaveAttribute('rel', /noopener/);

  const directions = fariq.locator('details.directions');
  await directions.getByText('Directions', { exact: true }).click();
  await expect(directions.getByRole('link', { name: 'Google Maps' })).toHaveAttribute('href', 'https://www.google.com/maps/search/?api=1&query=Haidilao%20SS15');
  await expect(directions.getByRole('link', { name: 'Waze' })).toHaveAttribute('href', 'https://waze.com/ul?q=Haidilao%20SS15&navigate=yes');
  await expect(directions.getByRole('link', { name: 'Apple Maps' })).toHaveAttribute('href', 'https://maps.apple.com/?q=Haidilao%20SS15');
  await expect(directions.getByRole('button', { name: 'Copy address' })).toBeVisible();
  await expectAccessible(fariq);
});

test('the copy button puts the address on the clipboard', async ({ browser }) => {
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  const aina = await context.newPage();
  await newEventAsOrganiser(aina, 'Aina');
  await aina.locator('details.directions').getByText('Directions', { exact: true }).click();
  await aina.getByRole('button', { name: 'Copy address' }).click();
  await expect(aina.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await aina.evaluate(() => navigator.clipboard.readText())).toBe('Haidilao SS15');
});

test('while the date is being voted on there is nothing to put in a calendar yet, but the way there is', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  await newEventAsOrganiser(aina, 'Aina');
  await aina.getByText('Vote on the date', { exact: true }).click();
  const day = daysAhead(70);
  await aina.getByLabel('Start date').fill(day);
  await aina.getByRole('button', { name: 'Add a date' }).click();
  // The page swaps in after the click returns: wait for the date to be listed.
  await expect(aina.getByText(writtenWhen({ startDate: day }), { exact: true })).toBeVisible();
  await expect(aina.getByRole('link', { name: 'Google Calendar' })).toHaveCount(0);
  await expect(aina.getByRole('link', { name: 'Add to calendar' })).toHaveCount(0);
  await expect(aina.locator('details.directions')).toBeVisible();
});
