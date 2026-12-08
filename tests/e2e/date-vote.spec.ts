import { test, expect } from '@playwright/test';
import { daysAhead, expectAccessible, joinedFriend, newEventAsOrganiser, writtenWhen } from './helpers';

/** Voting on an event's date (spec §6.3). */

test('the organiser offers two dates, a friend ticks one, and the organiser picks it', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const friend = await joinedFriend(browser, host, eventUrl, 'Fariq');
  await host.goto(eventUrl);
  await host.getByText('Vote on the date', { exact: true }).click();
  for (const day of [daysAhead(70), daysAhead(77)]) {
    await host.getByLabel('Start date').fill(day);
    await host.getByRole('button', { name: 'Add a date' }).click();
    // The page swaps in after the click returns: wait for the date to be listed before adding the next.
    await expect(host.getByText(writtenWhen({ startDate: day }), { exact: true })).toBeVisible();
  }
  await expect(host.getByText(/^Date to be decided · 2 options/)).toBeVisible();
  await expectAccessible(host);
  await friend.goto(eventUrl);
  await friend.getByRole('button', { name: 'I can make it' }).last().click();
  // The click returns before the tick is saved: wait for the friend's page to show it, or the organiser's may load first.
  await expect(friend.getByRole('button', { name: 'I can make it' }).last()).toHaveAttribute('aria-pressed', 'true');
  await host.goto(eventUrl);
  await expect(host.getByText('1 can make it: Fariq')).toBeVisible();
  // Picking ends the vote, so it asks first (review F5).
  await host.getByText('Pick this date', { exact: true }).last().click();
  // Each date has its own question, folded away until its button is pressed: only the open one is read.
  await expect(host.locator('details[open]').getByText(/That ends the vote, and everyone's ticks are cleared/)).toBeVisible();
  await host.getByRole('button', { name: 'Yes, pick it' }).click();
  await expect(host.getByText(`Date set to ${writtenWhen({ startDate: daysAhead(77) })}`)).toBeVisible();
  await expect(host.getByRole('button', { name: 'I can make it' })).toHaveCount(0);
});

test('a tick that comes too late is explained, and Home says the date is still to be decided', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const friend = await joinedFriend(browser, host, eventUrl, 'Mei');
  await host.goto(eventUrl);
  await host.getByText('Vote on the date', { exact: true }).click();
  await host.getByLabel('Start date').fill(daysAhead(70));
  await host.getByRole('button', { name: 'Add a date' }).click();
  await expect(host.getByText(writtenWhen({ startDate: daysAhead(70) }), { exact: true })).toBeVisible();
  // The same date again is refused beside the field, keeping what was typed.
  await host.getByLabel('Start date').fill(daysAhead(70));
  await host.getByRole('button', { name: 'Add a date' }).click();
  await expect(host.getByText('That date is already an option.')).toBeVisible();
  await expect(host.getByLabel('Start date')).toHaveValue(daysAhead(70));
  await expectAccessible(host);

  await friend.goto('/');
  await expect(friend.getByRole('region', { name: 'Coming up' }).getByRole('link', { name: /Steamboat Night/ })).toContainText('Date to be decided');
  await friend.goto(eventUrl);
  await expect(friend.getByRole('button', { name: 'I can make it' })).toBeVisible();
  await host.getByText('Pick this date', { exact: true }).click();
  await host.getByRole('button', { name: 'Yes, pick it' }).click();
  await expect(host.getByRole('status')).toContainText('Date set to');
  await friend.getByRole('button', { name: 'I can make it' }).click();
  await expect(friend.getByRole('alert')).toHaveText("That date isn't an option any more.");
  await expect(friend.getByText(`${writtenWhen({ startDate: daysAhead(70) })} · Haidilao SS15`, { exact: true })).toBeVisible();
});

// Review F5 and suggestion 8: removing a date threw away other people's ticks with no warning, and the front-runner wasn't marked.
test('the date with the most ticks is marked, the count of voters is shown, and removing a ticked date asks first', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const friend = await joinedFriend(browser, host, eventUrl, 'Fariq');
  await host.goto(eventUrl);
  await host.getByText('Vote on the date', { exact: true }).click();
  for (const day of [daysAhead(70), daysAhead(77)]) {
    await host.getByLabel('Start date').fill(day);
    await host.getByRole('button', { name: 'Add a date' }).click();
    await expect(host.getByText(writtenWhen({ startDate: day }), { exact: true })).toBeVisible();
  }
  await expect(host.getByText('0 of 2 have voted')).toBeVisible();
  await expect(host.getByText('Leading', { exact: true })).toHaveCount(0);

  await friend.goto(eventUrl);
  await friend.getByRole('button', { name: 'I can make it' }).last().click();
  await expect(friend.getByRole('button', { name: 'I can make it' }).last()).toHaveAttribute('aria-pressed', 'true');
  await host.reload();
  await expect(host.getByText('1 of 2 have voted')).toBeVisible();
  const second = host.locator('.date-option').last();
  await expect(second.getByText('Leading', { exact: true })).toBeVisible();
  await expect(host.locator('.date-option').first().getByText('Leading', { exact: true })).toHaveCount(0);
  await expectAccessible(host);

  // The date nobody ticked goes at once; the one Fariq ticked asks first, and says whose ticks go with it.
  await host.locator('.date-option').first().getByRole('button', { name: 'Remove' }).click();
  await expect(host.locator('.date-option')).toHaveCount(1);
  await host.locator('.date-option').first().getByText('Remove', { exact: true }).click();
  await expect(host.getByText('Remove this date? 1 person ticked it, and their tick goes with it.')).toBeVisible();
  await host.getByRole('button', { name: 'Remove date' }).click();
  await expect(host.locator('.date-option')).toHaveCount(0);
  await expect(host.getByText('Vote on the date', { exact: true })).toBeVisible();
});
