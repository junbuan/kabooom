import { test, expect, type Page } from '@playwright/test';
import { readCaptured } from '../../src/lib/mail/capture';
import { MAIL_DIR } from './e2e-env.mjs';
import { expectAccessible, joinedFriend, newEventAsOrganiser } from './helpers';

/** "Post an update": the organiser tells everyone in an event something new; it stays on the page and goes out by email. */

const recent = (page: Page) => page.getByRole('region', { name: 'Recent' });

test('the organiser posts an update: it shows on the page, in Notifications and in an email, for everyone but them', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina);
  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
  // Words that are this test's own, so its email can be told from every other test's.
  const token = `lobby-${Date.now()}`;

  await aina.goto(eventUrl);
  await aina.getByText('Post an update', { exact: true }).click();
  await expect(aina.getByText('Everyone in the event is emailed this, and it stays here. Up to 1,000 characters.')).toBeVisible();
  await aina.getByLabel("What's new").fill(`We meet at the lobby at 6:45 (${token}).\nBring a jacket.`);
  await expectAccessible(aina);
  await aina.getByRole('button', { name: 'Post and email everyone' }).click();
  await expect(aina.getByRole('status').filter({ hasText: 'Posted. Everyone in the event has been told.' })).toBeVisible();
  await expect(aina.locator('.update')).toContainText(`We meet at the lobby at 6:45 (${token}).`);
  await expect(aina.locator('.update-meta')).toContainText('Aina ·');
  await expectAccessible(aina);

  // A member sees it, and has no form to post another.
  await fariq.goto(eventUrl);
  await expect(fariq.locator('.update')).toContainText(`We meet at the lobby at 6:45 (${token}).`);
  await expect(fariq.getByText('Post an update', { exact: true })).toHaveCount(0);
  await expectAccessible(fariq);
  await fariq.goto('/notifications');
  await expect(recent(fariq)).toContainText(`Aina posted an update on Steamboat Night: “We meet at the lobby at 6:45 (${token}). Bring a jacket.”`);

  // One email went out, to Fariq: the organiser is not emailed about their own update.
  await expect.poll(async () => (await readCaptured(MAIL_DIR)).filter(mail => mail.text.includes(token)).length).toBe(1);
  const mail = (await readCaptured(MAIL_DIR)).find(m => m.text.includes(token))!;
  expect(mail.subject).toBe('Steamboat Night: an update from Aina');
  expect(mail.text).toContain('Aina posted an update on Steamboat Night.');
  expect(mail.text).toContain('Bring a jacket.');
});

test('an update that is too long comes back with what was typed and says why', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina);
  await aina.goto(eventUrl);
  await aina.getByText('Post an update', { exact: true }).click();
  const long = 'Bring snacks. '.repeat(80);
  await aina.getByLabel("What's new").fill(long);
  await aina.getByRole('button', { name: 'Post and email everyone' }).click();
  await expect(aina.getByText('Keep it to 1,000 characters or fewer.')).toBeVisible();
  // The form is still open, with the words in it, and nothing was posted.
  await expect(aina.getByLabel("What's new")).toHaveValue(long);
  await expect(aina.locator('.update')).toHaveCount(0);
  await expect(aina.getByLabel("What's new")).toHaveAttribute('aria-invalid', 'true');
  await expectAccessible(aina);
});

test('a cancelled event takes no more updates', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina);
  await aina.goto(eventUrl);
  await aina.getByText('Cancel event', { exact: true }).click();
  await aina.getByRole('button', { name: 'Cancel for everyone' }).click();
  await expect(aina.getByText(/Event cancelled/)).toBeVisible();
  await expect(aina.getByText('Post an update', { exact: true })).toHaveCount(0);
});
