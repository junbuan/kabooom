import { test, expect } from '@playwright/test';
import pg from 'pg';
import { readCaptured } from '../../src/lib/mail/capture';
import { addDays } from '../../src/lib/plan-again';
import { BASE_URL, E2E_DATABASE_URL, MAIL_DIR } from './e2e-env.mjs';
import { EVENT_DATE, expectAccessible, invitedFriend, joinedFriend, newEventAsOrganiser } from './helpers';

/** An answer-by date: said on the event, and the one email the day before to those who haven't answered. */

/** Sets an event's answer-by date to tomorrow, Malaysian time, so the daily job nudges for it today. */
async function answerByTomorrow(eventId: string): Promise<void> {
  const client = new pg.Client({ connectionString: E2E_DATABASE_URL });
  await client.connect();
  try {
    await client.query(`update events set answer_by = ((now() at time zone 'Asia/Kuala_Lumpur')::date + 1) where id = $1`, [eventId]);
  } finally {
    await client.end();
  }
}

test('the organiser sets an answer-by date; everyone invited sees it; a day on or before the event is the only kind accepted', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  const friend = await invitedFriend(browser, aina, eventUrl, 'Fariq');

  await aina.goto(`${eventUrl}/edit`);
  await expect(aina.getByLabel('Answer by (optional)')).toHaveValue('');
  // After the event starts is refused, beside its field, and nothing is lost.
  await aina.getByLabel('Answer by (optional)').fill(addDays(EVENT_DATE, 1));
  await aina.getByRole('button', { name: 'Save changes' }).click();
  await expect(aina.getByText("Pick a day on or before the event's start date.")).toBeVisible();
  await expect(aina.getByLabel('Answer by (optional)')).toHaveValue(addDays(EVENT_DATE, 1));
  await expectAccessible(aina);
  const wanted = addDays(EVENT_DATE, -5);
  await aina.getByLabel('Answer by (optional)').fill(wanted);
  await aina.getByRole('button', { name: 'Save changes' }).click();
  await expect(aina.getByRole('heading', { level: 1, name: 'Steamboat Night' })).toBeVisible();
  await expect(aina.locator('.event-head').getByText(/^Answers wanted by /)).toBeVisible();

  // Someone who has not answered is asked, in so many words.
  await friend.reload();
  await expect(friend.locator('.event-head').getByText(/^Please answer by /)).toBeVisible();
  await friend.getByRole('button', { name: 'Going' }).click();
  await expect(friend.getByRole('heading', { level: 3, name: /^Going \(/ })).toBeVisible();
  await expect(friend.locator('.event-head').getByText(/^Answers wanted by /)).toBeVisible();

  // Taking it away is as easy.
  await aina.goto(`${eventUrl}/edit`);
  await aina.getByLabel('Answer by (optional)').fill('');
  await aina.getByRole('button', { name: 'Save changes' }).click();
  await expect(aina.getByRole('heading', { level: 1, name: 'Steamboat Night' })).toBeVisible();
  await expect(aina.locator('.event-head').getByText(/Answers wanted by|Please answer by/)).toHaveCount(0);
});

test('the daily job nudges the ones who have not answered the day before, once', async ({ browser, request }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  const eventId = new URL(eventUrl).pathname.split('/')[2];
  // Fariq has an account and has been invited, and has not answered; Mei has answered.
  await invitedFriend(browser, aina, eventUrl, 'Fariq');
  await joinedFriend(browser, aina, eventUrl, 'Mei');
  await answerByTomorrow(eventId);
  const mailsAbout = async () => (await readCaptured(MAIL_DIR)).filter(mail => mail.subject === 'Steamboat Night: please answer by tomorrow');
  const before = (await mailsAbout()).length;

  const run = await request.get('/api/cron/reminders', { headers: { Authorization: 'Bearer test-cron-secret' } });
  expect(run.status()).toBe(200);
  expect((await run.json()).answerByEmails).toBeGreaterThanOrEqual(1);
  // Fariq is emailed, Mei (who answered) is not, and the organiser is not.
  const sent = (await mailsAbout()).slice(before);
  expect(sent).toHaveLength(1);
  expect(sent[0].text).toContain('Aina would like your answer for Steamboat Night by tomorrow');
  expect(sent[0].text).toContain(`Answer: ${BASE_URL}/events/${eventId}`);
  // The same day's second run sends nothing more.
  const again = await request.get('/api/cron/reminders', { headers: { Authorization: 'Bearer test-cron-secret' } });
  expect((await again.json()).answerByEmails).toBe(0);
  expect((await mailsAbout()).slice(before)).toHaveLength(1);
});
