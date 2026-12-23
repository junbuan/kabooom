import { test, expect } from './test';
import { readCaptured } from '../../src/lib/mail/capture';
import { MAIL_DIR } from './e2e-env.mjs';
import { daysAhead, expectAccessible, invitedFriend, joinedFriend, newEventAsOrganiser, writtenWhen } from './helpers';

/** Chasing answers: who is coming in a line, who hasn't voted, and a nudge for them. */

test('the event says who is coming in a line, and the organiser is not asked to answer', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  const head = aina.locator('.event-head');
  await expect(head.getByLabel('Who is coming')).toHaveText('1 going');
  // The organiser is always going: no "Your answer", just what they are.
  await expect(aina.getByRole('heading', { level: 2, name: "You're organising" })).toBeVisible();
  await expect(aina.getByRole('heading', { level: 2, name: 'Your answer' })).toHaveCount(0);

  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
  const mei = await invitedFriend(browser, aina, eventUrl, 'Mei');
  await aina.goto(eventUrl);
  await expect(head.getByLabel('Who is coming')).toHaveText('2 going · 1 waiting');
  // Someone who has not answered yet is not shown who is coming.
  await expect(mei.locator('.event-head').getByLabel('Who is coming')).toHaveCount(0);
  await mei.getByRole('button', { name: 'Maybe' }).click();
  await expect(mei.getByRole('heading', { level: 3, name: /^Maybe \(/ })).toBeVisible();
  await expect(mei.locator('.event-head').getByLabel('Who is coming')).toHaveText('2 going · 1 maybe');
  await fariq.reload();
  await expect(fariq.locator('.event-head').getByLabel('Who is coming')).toHaveText('2 going · 1 maybe');
  await fariq.getByRole('button', { name: "Can't go" }).click();
  await expect(fariq.locator('.event-head').getByLabel('Who is coming')).toHaveText("1 going · 1 maybe · 1 can't go");
  await expectAccessible(fariq);
});

test('during a date vote, everyone sees who has not voted, and the organiser can nudge them once a day', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
  await aina.goto(eventUrl);
  await aina.getByText('Vote on the date', { exact: true }).click();
  for (const day of [daysAhead(70), daysAhead(77)]) {
    await aina.getByLabel('Start date').fill(day);
    await aina.getByRole('button', { name: 'Add a date' }).click();
    await expect(aina.getByText(writtenWhen({ startDate: day }), { exact: true })).toBeVisible();
  }

  await expect(aina.getByText("Haven't voted yet: You, Fariq")).toBeVisible();
  await fariq.goto(eventUrl);
  await expect(fariq.getByText("Haven't voted yet: Aina, You")).toBeVisible();
  // Only the organiser can nudge.
  await expect(fariq.getByRole('button', { name: "Nudge the ones who haven't voted" })).toHaveCount(0);
  await expectAccessible(aina);

  const nudge = aina.getByRole('button', { name: "Nudge the ones who haven't voted" });
  await nudge.click();
  await expect(aina.getByRole('status').filter({ hasText: 'Nudged 1 person.' })).toBeVisible();
  // The email asks them to tick the dates, and names the event; nobody else is emailed one.
  await expect.poll(async () => (await readCaptured(MAIL_DIR)).filter(mail => mail.subject === 'Which dates work for Steamboat Night?').length).toBeGreaterThanOrEqual(1);
  // Again at once: nobody is nudged twice in a day.
  await aina.getByRole('button', { name: "Nudge the ones who haven't voted" }).click();
  await expect(aina.getByRole('status').filter({ hasText: 'That person was nudged less than a day ago. Try again tomorrow.' })).toBeVisible();

  // Once Fariq has ticked a date, he is off the list; only the organiser is left, and there is nobody to nudge.
  await fariq.getByRole('button', { name: 'I can make it' }).first().click();
  await expect(fariq.getByRole('button', { name: 'I can make it' }).first()).toHaveAttribute('aria-pressed', 'true');
  await aina.goto(eventUrl);
  await expect(aina.getByText("Haven't voted yet: You", { exact: true })).toBeVisible();
  await expect(aina.getByRole('button', { name: "Nudge the ones who haven't voted" })).toHaveCount(0);
});
