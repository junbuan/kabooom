import { test, expect, type Page } from '@playwright/test';
import { addDays, addMonths } from '../../src/lib/plan-again';
import { EVENT_DATE, expectAccessible, joinedFriend, newEventAsOrganiser } from './helpers';

/** Plan again: a new event that starts as a copy of one you were in, with a date to pick and, for the organiser, the same people to invite. */

const todo = (page: Page) => page.getByRole('region', { name: 'To do' });

test('the organiser plans again: the old event fills the form, a date is one tap, and the same people can be invited', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');

  await aina.goto(eventUrl);
  await aina.getByRole('link', { name: 'Plan again' }).click();
  await expect(aina).toHaveURL(/\/events\/new\?from=[A-Za-z0-9]{12}$/);
  await expect(aina.getByRole('heading', { level: 2, name: 'Planning Steamboat Night again' })).toBeVisible();
  // Its words and times are in, and the date is for the person to pick.
  await expect(aina.getByLabel('Title')).toHaveValue('Steamboat Night');
  await expect(aina.getByLabel('Place')).toHaveValue('Haidilao SS15');
  await expect(aina.getByLabel('Start time')).toHaveValue('19:00');
  await expect(aina.getByLabel('Start date')).toHaveValue('');
  // Cancel goes back to the event being planned again, not to Events.
  await expect(aina.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', new URL(eventUrl).pathname);
  await expectAccessible(aina);

  // One tap on a suggestion fills the date; the event was 60 days ahead, so next week is 7 days on from it.
  await aina.getByRole('link', { name: /^Same day next week:/ }).click();
  await expect(aina.getByLabel('Start date')).toHaveValue(addDays(EVENT_DATE, 7));
  await expect(aina.getByRole('link', { name: /^Same day next week:/ })).toHaveAttribute('aria-current', 'true');
  await aina.getByRole('link', { name: /^Same day next month:/ }).click();
  await expect(aina.getByLabel('Start date')).toHaveValue(addMonths(EVENT_DATE, 1));
  await expect(aina.getByLabel('Start time')).toHaveValue('19:00');

  // The box names who would be invited, never their addresses; nothing is sent unless it is ticked.
  const box = aina.getByLabel('Email an invitation to the person from Steamboat Night');
  await expect(box).not.toBeChecked();
  await expect(aina.getByText('Fariq. They are asked to answer')).toBeVisible();
  await box.check();
  await expectAccessible(aina);
  await aina.getByRole('button', { name: 'Create event' }).click();
  await expect(aina.getByRole('heading', { level: 1, name: 'Steamboat Night' })).toBeVisible();
  await expect(aina.getByRole('status').filter({ hasText: 'Invited 1 person from the last one by email.' })).toBeVisible();
  await expect(aina.locator('.invite-list li')).toHaveCount(1);

  // Fariq has an invitation to the new event, to answer, as for any invitation.
  await fariq.goto('/notifications');
  await expect(todo(fariq).getByRole('link', { name: /Steamboat Night/ })).toBeVisible();
});

test('nobody is invited unless the box is ticked', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
  await aina.goto(eventUrl);
  await aina.getByRole('link', { name: 'Plan again' }).click();
  await aina.getByRole('link', { name: /^Same day next week:/ }).click();
  await aina.getByRole('button', { name: 'Create event' }).click();
  await expect(aina.getByRole('heading', { level: 1, name: 'Steamboat Night' })).toBeVisible();
  await expect(aina.getByText(/Invited \d+ people? from the last one/)).toHaveCount(0);
  await expect(aina.locator('.invite-list li')).toHaveCount(0);
  await fariq.goto('/notifications');
  await expect(todo(fariq).getByRole('link', { name: /Steamboat Night/ })).toHaveCount(0);
});

test('a member can plan it again too, but only the organiser is offered the same people', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
  await fariq.goto(eventUrl);
  await fariq.getByRole('link', { name: 'Plan again' }).click();
  await expect(fariq.getByLabel('Title')).toHaveValue('Steamboat Night');
  await expect(fariq.getByLabel(/^Email an invitation to/)).toHaveCount(0);
  await fariq.getByRole('link', { name: /^Same day next week:/ }).click();
  await fariq.getByRole('button', { name: 'Create event' }).click();
  await expect(fariq.getByRole('heading', { level: 1, name: 'Steamboat Night' })).toBeVisible();
  // The new event is Fariq's: Fariq organises it.
  await expect(fariq.getByRole('link', { name: 'Edit event' })).toBeVisible();
});

test('an address that is not an event you were in gives the ordinary blank form', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  await newEventAsOrganiser(aina, 'Aina');
  await aina.goto('/events/new?from=nosuchevent1');
  await expect(aina.getByRole('heading', { level: 1, name: 'New event' })).toBeVisible();
  await expect(aina.getByText(/Planning .* again/)).toHaveCount(0);
  await expect(aina.getByLabel('Title')).toHaveValue('');
});

test.describe('without JavaScript', () => {
  test('it works as plain links and a form', async ({ browser }) => {
    const aina = await (await browser.newContext()).newPage();
    const eventUrl = await newEventAsOrganiser(aina, 'Aina');
    await joinedFriend(browser, aina, eventUrl, 'Fariq');
    const plain = await (await browser.newContext({ javaScriptEnabled: false, storageState: await aina.context().storageState() })).newPage();
    await plain.goto(eventUrl);
    await plain.getByRole('link', { name: 'Plan again' }).click();
    await plain.getByRole('link', { name: /^Same day next week:/ }).click();
    await expect(plain.getByLabel('Start date')).toHaveValue(addDays(EVENT_DATE, 7));
    await plain.getByLabel(/^Email an invitation to/).check();
    await plain.getByRole('button', { name: 'Create event' }).click();
    await expect(plain.getByRole('status').filter({ hasText: 'Invited 1 person from the last one by email.' })).toBeVisible();
  });
});
