import { test, expect, type Browser, type Page } from '@playwright/test';
import { expectAccessible, inviteLinkFor, newEventAsOrganiser, signIn, uniqueEmail } from './helpers';

/** The host's event and its shared link: Steamboat Night, with Aina going. */
async function sharedLink(browser: Browser): Promise<{ host: Page; eventUrl: string; link: string }> {
  // (Scripts on, whatever the test around it sets: the host has to sign in.)
  const host = await (await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'], javaScriptEnabled: true })).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const link = await host.getByRole('textbox', { name: 'Invite link' }).inputValue();
  expect(link).toMatch(/\/join\/[0-9a-f]{32}$/);
  return { host, eventUrl, link };
}

test('the organiser copies the link, and it is what a friend opens', async ({ browser }) => {
  const { host, link } = await sharedLink(browser);
  await host.getByRole('button', { name: 'Copy link' }).click();
  await expect(host.getByText('Copied')).toBeVisible();
  expect(await host.evaluate(() => navigator.clipboard.readText())).toBe(link);
  await expectAccessible(host);
});

// Review: tapping a WhatsApp link to a recorded answer took eight actions over five pages, and the answer had to be tapped again after
// signing in. Now the answers are first, and the one tapped is kept through sign-in.
test('a friend opens the shared link, taps Going, signs in, and is in: no second tap', async ({ browser }) => {
  const { eventUrl, link } = await sharedLink(browser);
  const friend = await (await browser.newContext()).newPage();
  await friend.goto(link);
  await expect(friend.getByRole('heading', { level: 1, name: 'Aina invited you to Steamboat Night' })).toBeVisible();
  // Pasted into a chat, the link previews as what it is.
  expect(await friend.locator('head meta[property="og:description"]').getAttribute('content')).toMatch(/^Aina invited you to Steamboat Night · .+ · Haidilao SS15$/);
  // How many are going, the three answers, and what happens next: all there before signing in.
  await expect(friend.getByText('1 going', { exact: true })).toBeVisible();
  const answers = friend.getByRole('group', { name: 'Your answer' });
  await expect(answers.getByRole('link')).toHaveText(['Going', 'Maybe', "Can't go"]);
  await expect(friend.getByText("No password: sign in with a 6-digit code we email you. Your answer is saved as soon as you're in.")).toBeVisible();
  await expectAccessible(friend);

  await answers.getByRole('link', { name: 'Going' }).click();
  await friend.waitForURL(/\/signin\?next=%2Fjoin%2F/);
  // The answer waits in the browser, never in the link: nothing joins by opening an address.
  expect(new URL(friend.url()).searchParams.has('answer')).toBe(false);
  expect(friend.url()).not.toContain('going');
  await expect(friend.getByText("You'll go straight back to your invitation.")).toBeVisible();
  await signIn(friend, uniqueEmail('friend'), 'Fariq');
  // Straight into the event as Going: it was already said.
  await expect(friend).toHaveURL(eventUrl);
  await expect(friend.getByRole('heading', { level: 3, name: 'Going (2)' })).toBeVisible();
});

test('the answer tapped is the answer given: Maybe and Can\'t go too', async ({ browser }) => {
  const { eventUrl, link } = await sharedLink(browser);
  for (const [answer, heading] of [['Maybe', 'Maybe (1)'], ["Can't go", "Can't go (1)"]] as const) {
    const friend = await (await browser.newContext()).newPage();
    await friend.goto(link);
    await friend.getByRole('group', { name: 'Your answer' }).getByRole('link', { name: answer }).click();
    await friend.waitForURL(/\/signin\?next=/);
    await signIn(friend, uniqueEmail('friend'), 'Fariq');
    await expect(friend).toHaveURL(eventUrl);
    await expect(friend.getByRole('heading', { level: 3, name: heading })).toBeVisible();
    // And it is that button that is pressed, so the friend can change their mind at once.
    await expect(friend.getByRole('button', { name: answer, exact: true })).toHaveAttribute('aria-pressed', 'true');
  }
});

test('the last answer tapped wins, and an answer kept for another invitation or for too long is not used', async ({ browser }) => {
  const { link } = await sharedLink(browser);
  const friend = await (await browser.newContext()).newPage();
  await friend.goto(link);
  const answers = friend.getByRole('group', { name: 'Your answer' });
  await answers.getByRole('link', { name: 'Going' }).click();
  await friend.waitForURL(/\/signin\?next=/);
  await friend.goBack();
  await friend.getByRole('group', { name: 'Your answer' }).getByRole('link', { name: 'Maybe' }).click();
  await friend.waitForURL(/\/signin\?next=/);
  expect(await friend.evaluate(() => JSON.parse(localStorage.getItem('kabooom:pending-answer')!).answer)).toBe('maybe');

  // Signed in, with an answer kept for some other invitation, or one that went stale: the answers are there to tap, and nothing is sent.
  const path = new URL(link).pathname;
  for (const kept of [
    { path: '/join/someone-elses', answer: 'going', at: Date.now() },
    { path, answer: 'going', at: Date.now() - 2 * 60 * 60 * 1000 },
  ]) {
    await friend.evaluate(value => localStorage.setItem('kabooom:pending-answer', JSON.stringify(value)), kept);
    await signIn(friend, uniqueEmail('late'), 'Fariq');
    await friend.goto(link);
    await expect(friend.getByRole('button', { name: 'Going', exact: true })).toBeVisible();
    await friend.waitForLoadState('networkidle');
    await expect(friend).toHaveURL(link);
    // A stale one is thrown away, another invitation's is kept for it.
    expect(await friend.evaluate(() => localStorage.getItem('kabooom:pending-answer') !== null)).toBe(kept.path !== path);
    await friend.context().clearCookies();
  }
});

test('opening the shared link while signed in does not join anyone: an answer is still a tap', async ({ browser }) => {
  const { link } = await sharedLink(browser);
  const friend = await (await browser.newContext()).newPage();
  await signIn(friend, uniqueEmail('friend'), 'Fariq');
  await friend.goto(link);
  await expect(friend.getByRole('heading', { level: 1, name: 'Aina invited you to Steamboat Night' })).toBeVisible();
  await expect(friend.getByRole('button', { name: 'Going', exact: true })).toBeVisible();
  await friend.waitForLoadState('networkidle');
  await expect(friend).toHaveURL(link);
  await expectAccessible(friend);
  await friend.getByRole('button', { name: 'Going', exact: true }).click();
  await expect(friend.getByRole('heading', { level: 3, name: 'Going (2)' })).toBeVisible();
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the answers are links on to sign-in, as "Sign in to answer" was', async ({ browser, page }) => {
    const { link } = await sharedLink(browser);
    await page.goto(link);
    await expect(page.getByText('1 going', { exact: true })).toBeVisible();
    for (const answer of ['Going', 'Maybe', "Can't go"]) {
      await expect(page.getByRole('link', { name: answer })).toHaveAttribute('href', `/signin?next=${encodeURIComponent(new URL(link).pathname)}`);
    }
  });
});

test('an emailed invitation says how many are going and what happens next, and still leads to sign-in', async ({ browser }) => {
  const { host, eventUrl } = await sharedLink(browser);
  const friendEmail = uniqueEmail('friend');
  await host.goto(eventUrl);
  await host.getByLabel('Email addresses').fill(friendEmail);
  await host.getByRole('button', { name: 'Send invitations' }).click();
  await expect(host.getByRole('status')).toHaveText('1 invited');
  const guest = await (await browser.newContext()).newPage();
  await guest.goto(await inviteLinkFor(friendEmail));
  await expect(guest.getByText('1 going', { exact: true })).toBeVisible();
  await expect(guest.getByText('No password: sign in with a 6-digit code we email you. Then you can answer.')).toBeVisible();
  await expectAccessible(guest);
  await guest.getByRole('link', { name: 'Sign in to respond' }).click();
  await guest.waitForURL(/\/signin\?next=%2Finvite%2F/);
  await expect(guest.getByText("You'll go straight back to your invitation.")).toBeVisible();
});

test('resetting the link turns the old one off', async ({ browser, page }) => {
  const host = await (await browser.newContext()).newPage();
  await newEventAsOrganiser(host);
  const old = await host.getByRole('textbox', { name: 'Invite link' }).inputValue();
  await host.getByText('Reset link', { exact: true }).click();
  await expect(host.getByText('Make a new link? The old one stops working. People already in stay.')).toBeVisible();
  await host.getByRole('button', { name: 'Make a new link' }).click();
  await expect(host.getByText('New link made. The old one no longer works.')).toBeVisible();
  expect(await host.getByRole('textbox', { name: 'Invite link' }).inputValue()).not.toBe(old);
  expect((await page.goto(old))?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: "This invite link doesn't work" })).toBeVisible();
});

test('the copy status stays in place, so screen readers announce Copied', async ({ page }) => {
  await newEventAsOrganiser(page);
  const status = page.locator('[data-copy-status]');
  await expect(status).toBeAttached();
  // A live region that only appears with its text is often not read out.
  expect(await status.evaluate(el => getComputedStyle(el).display)).not.toBe('none');
});

test('a reset that fails says so, and stays open to try again', async ({ page }) => {
  await newEventAsOrganiser(page);
  await page.getByText('Reset link', { exact: true }).click();
  // Point the form at an event that doesn't exist, so the reset is refused.
  const resetForm = page.locator('form', { has: page.getByRole('button', { name: 'Make a new link' }) });
  await resetForm.locator('input[name="eventId"]').evaluate(el => { (el as HTMLInputElement).value = 'nope'; });
  await page.getByRole('button', { name: 'Make a new link' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Something went wrong. Try again.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Make a new link' })).toBeVisible();
});
