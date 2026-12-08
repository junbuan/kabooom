import { test, expect, type Browser } from '@playwright/test';
import { signIn, uniqueEmail, inviteLinkFor, expectAccessible, daysAhead, EVENT_DATE, writtenWhen } from './helpers';

async function organiserWithEvent(browser: Browser, title = 'Steamboat Night') {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, uniqueEmail('host'), 'Aina');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Events' }).click();
  await page.getByRole('link', { name: 'New event' }).click();
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Start date').fill(EVENT_DATE);
  await page.getByLabel('Start time').fill('19:00');
  await page.getByLabel('Place').fill('Haidilao SS15');
  await page.getByRole('button', { name: 'Create event' }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  return { context, page, url: page.url() };
}

test('an organiser creates an event and finds it on Home under Coming up', async ({ browser }) => {
  const { page } = await organiserWithEvent(browser);
  const when = writtenWhen({ startDate: EVENT_DATE, startTime: '19:00' });
  await expect(page.getByText(`${when} · Haidilao SS15`, { exact: true })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).click();
  await expect(page.getByRole('region', { name: 'Coming up' }).getByRole('link', { name: /Steamboat Night/ })).toBeVisible();
  await expectAccessible(page);
});

// Review F12: every time is Malaysian time, and nothing said so.
test('the forms and the event page say times are Malaysian time', async ({ page }) => {
  await signIn(page, uniqueEmail('host'), 'Aina');
  await page.goto('/events/new');
  await expect(page.getByText('Times are Malaysian time (MYT).')).toBeVisible();
  await page.getByLabel('Title').fill('Day trip');
  await page.getByLabel('Start date').fill(EVENT_DATE);
  await page.getByLabel('Place').fill('Port Dickson');
  await page.getByRole('button', { name: 'Create event' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Day trip' })).toBeVisible();
  // All day: there is no time to say it about.
  await expect(page.locator('.event-head').getByText('Times are Malaysian time (MYT).')).toHaveCount(0);
  await page.getByRole('link', { name: 'Edit event' }).click();
  await page.getByLabel('Start time').fill('09:00');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Day trip' })).toBeVisible();
  await expect(page.locator('.event-head').getByText('Times are Malaysian time (MYT).')).toBeVisible();
});

// Review U1: a double tap on Create event used to make two events.
test('a double tap on Create event makes one event', async ({ page }) => {
  await signIn(page, uniqueEmail('host'), 'Aina');
  await page.goto('/events/new');
  await page.getByLabel('Title').fill('Double Tap Dinner');
  await page.getByLabel('Start date').fill(EVENT_DATE);
  await page.getByLabel('Start time').fill('19:00');
  await page.getByLabel('Place').fill('Haidilao SS15');
  await page.getByRole('button', { name: 'Create event' }).dblclick();
  await expect(page.getByRole('heading', { level: 1, name: 'Double Tap Dinner' })).toBeVisible();
  await page.goto('/events');
  await expect(page.getByRole('link', { name: /Double Tap Dinner/ })).toHaveCount(1);
});

test('the new event form keeps what was typed and explains a mistake beside the field', async ({ page }) => {
  await signIn(page, uniqueEmail('host'), 'Aina');
  await page.goto('/events/new');
  await expectAccessible(page);
  await page.getByLabel('Title').fill('   ');
  await page.getByLabel('Start date').fill(EVENT_DATE);
  await page.getByLabel('Start time').fill('19:00');
  await page.getByLabel('Place').fill('Haidilao SS15');
  await page.getByRole('button', { name: 'Create event' }).click();
  await expect(page.getByText('Give the event a name.')).toBeVisible();
  await expect(page.getByLabel('Place')).toHaveValue('Haidilao SS15');
  await expectAccessible(page);
});

test('a trip over several days shows as a date range, and an end before the start is explained', async ({ page }) => {
  await signIn(page, uniqueEmail('host'), 'Aina');
  await page.goto('/events/new');
  await page.getByLabel('Title').fill('Penang trip');
  await page.getByLabel('Start date').fill('2027-02-05');
  await page.getByLabel('End date').fill('2027-02-04');
  await page.getByLabel('Place').fill('George Town');
  await page.getByRole('button', { name: 'Create event' }).click();
  await expect(page.getByText('The end must be after the start.')).toBeVisible();
  await expect(page.getByLabel('Place')).toHaveValue('George Town');
  await expectAccessible(page);
  await page.getByLabel('End date').fill('2027-02-07');
  await page.getByRole('button', { name: 'Create event' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Penang trip' })).toBeVisible();
  await expect(page.getByText(/^Fri, 5 Feb( 2027)? – Sun, 7 Feb( 2027)? · George Town$/)).toBeVisible();
});

test('the plan keeps its lines, shows HTML as text and opens links in a new tab', async ({ page }) => {
  await signIn(page, uniqueEmail('host'), 'Aina');
  await page.goto('/events/new');
  await page.getByLabel('Title').fill('Steamboat Night');
  await page.getByLabel('Start date').fill(EVENT_DATE);
  await page.getByLabel('Place').fill('Haidilao SS15');
  await page.getByLabel('Plan').fill('Meet at the LRT at 6\nPhotos: https://drive.google.com/drive/folders/abc\n<b>not bold</b>');
  await page.getByRole('button', { name: 'Create event' }).click();
  const plan = page.getByRole('region', { name: 'Plan' });
  const drive = plan.getByRole('link', { name: 'https://drive.google.com/drive/folders/abc' });
  await expect(drive).toHaveAttribute('target', '_blank');
  await expect(drive).toHaveAttribute('rel', 'noopener noreferrer nofollow');
  // Review U5: a link in the plan looks like a link, not like the words around it.
  await expect(drive).toHaveCSS('text-decoration-line', 'underline');
  await expect(drive).not.toHaveCSS('color', await plan.evaluate(el => getComputedStyle(el).color));
  await expect(plan).toContainText('<b>not bold</b>');
  await expect(plan.locator('b')).toHaveCount(0);
  await expectAccessible(page);
});

test('the organiser edits an event, and nobody else can', async ({ browser, page }) => {
  const { page: host, url } = await organiserWithEvent(browser);
  await host.getByRole('link', { name: 'Edit event' }).click();
  await expect(host.getByLabel('Start date')).toHaveValue(EVENT_DATE);
  await expect(host.getByLabel('Start time')).toHaveValue('19:00');
  await expectAccessible(host);
  await host.getByLabel('Start time').fill('');
  const nextDay = daysAhead(61);
  await host.getByLabel('End date').fill(nextDay);
  await host.getByLabel('Plan').fill('Bring snacks');
  await host.getByRole('button', { name: 'Save changes' }).click();
  await expect(host).toHaveURL(url);
  const when = writtenWhen({ startDate: EVENT_DATE, endDate: nextDay });
  await expect(host.getByText(`${when} · Haidilao SS15`, { exact: true })).toBeVisible();
  await expect(host.getByRole('region', { name: 'Plan' })).toContainText('Bring snacks');
  await signIn(page, uniqueEmail('outsider'), 'Sam');
  expect((await page.goto(`${url}/edit`))?.status()).toBe(404);
});

test('a friend joins through the emailed link', async ({ browser }) => {
  const { page: host, url } = await organiserWithEvent(browser);
  const friend = uniqueEmail('friend');
  await host.getByLabel('Email addresses').fill(`${friend}, not-an-email`);
  await host.getByRole('button', { name: 'Send invitations' }).click();
  await expect(host.getByText('1 invited · 1 not a valid email')).toBeVisible();

  const guest = await (await browser.newContext()).newPage();
  await guest.goto(await inviteLinkFor(friend));
  await expect(guest.getByText('Aina invited you to Steamboat Night')).toBeVisible();
  await expectAccessible(guest);
  await guest.getByRole('link', { name: 'Sign in to respond' }).click();
  // The page swaps in after the click returns; signIn would otherwise open a fresh /signin without `next`.
  await expect(guest).toHaveURL(/\/signin\?next=%2Finvite%2F/);
  await signIn(guest, friend, 'Fariq');
  await expect(guest).toHaveURL(url);
  // Opening the invitation doesn't answer it: the friend picks Going, Maybe or Can't go (spec §6.2.2).
  await guest.getByRole('button', { name: 'Going' }).click();
  await expect(guest.getByRole('heading', { level: 3, name: 'Going (2)' })).toBeVisible();
  await expect(guest.getByText('Fariq')).toBeVisible();
  await expect(guest.getByLabel('Email addresses')).toHaveCount(0);
});

test('someone with an account sees the invitation at home and answers Going there', async ({ browser }) => {
  const friend = uniqueEmail('member');
  const other = await (await browser.newContext()).newPage();
  await signIn(other, friend, 'Mei');
  const { page: host, url } = await organiserWithEvent(browser);
  await host.getByLabel('Email addresses').fill(friend);
  await host.getByRole('button', { name: 'Send invitations' }).click();
  await expect(host.getByRole('status')).toHaveText('1 invited');
  // Before answering, the event page shows only the basics and the three answers.
  await other.goto(url);
  await expect(other.getByRole('button', { name: 'Going' })).toBeVisible();
  await expect(other.getByRole('heading', { level: 2, name: /Members/ })).toHaveCount(0);
  await expectAccessible(other);
  await other.goto('/');
  await expect(other.getByRole('heading', { level: 2, name: 'Invitations' })).toBeVisible();
  await expectAccessible(other);
  await other.getByRole('button', { name: 'Going' }).click();
  await expect(other.getByRole('heading', { level: 2, name: /Members/ })).toBeVisible();
  await expect(other.getByRole('heading', { level: 3, name: 'Going (2)' })).toBeVisible();
});

test('a broken link and an outsider both get a clear page', async ({ browser, page }) => {
  const { url } = await organiserWithEvent(browser);
  await page.goto('/invite/not-a-real-token');
  await expect(page.getByRole('heading', { level: 1, name: "This invitation link doesn't work" })).toBeVisible();
  await signIn(page, uniqueEmail('outsider'), 'Sam');
  expect((await page.goto(url))?.status()).toBe(404);
});

test('the organiser deletes an event, after a confirmation', async ({ browser }) => {
  const { page, url } = await organiserWithEvent(browser, 'Bubble tea run');
  await page.getByText('Delete event', { exact: true }).click();
  await expect(page.getByText('Delete Bubble tea run? Its bills and receipt photos are deleted for everyone.')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Delete for everyone' }).click();
  await expect(page).toHaveURL(/\/events\?deleted=1$/);
  await expect(page.getByRole('status')).toHaveText('Event deleted.');
  await expect(page.getByRole('link', { name: /Bubble tea run/ })).toHaveCount(0);
  expect((await page.goto(url))?.status()).toBe(404);
});

// Review U7: Events said "Nothing coming up." to someone with an invitation that Home showed.
test('Events lists the invitations waiting for an answer, as Home does', async ({ browser }) => {
  const { page: host, url } = await organiserWithEvent(browser);
  const friend = uniqueEmail('friend');
  await host.getByLabel('Email addresses').fill(friend);
  await host.getByRole('button', { name: 'Send invitations' }).click();
  await expect(host.getByRole('status')).toHaveText('1 invited');
  const page = await (await browser.newContext()).newPage();
  await page.goto(await inviteLinkFor(friend));
  await page.getByRole('link', { name: 'Sign in to respond' }).click();
  await page.waitForURL(/\/signin\?next=/);
  await signIn(page, friend, 'Mei');
  await expect(page).toHaveURL(url);

  await page.goto('/events');
  const invitations = page.getByRole('region', { name: 'Invitations' });
  await expect(invitations.getByRole('link', { name: /Steamboat Night/ })).toBeVisible();
  await expect(page.getByText('Nothing coming up yet. Answer an invitation above to see it here.')).toBeVisible();
  await expectAccessible(page);
  // Answering from here takes them into the event, and it moves under Coming up.
  await invitations.getByRole('button', { name: 'Going' }).click();
  await expect(page).toHaveURL(url);
  await page.goto('/events');
  await expect(page.getByRole('region', { name: 'Invitations' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Coming up' }).getByRole('link', { name: /Steamboat Night/ })).toBeVisible();
});

test("Events shows what's coming up, and History is a page of its own", async ({ page }) => {
  await signIn(page, uniqueEmail('host'), 'Aina');
  for (const [title, date] of [['Steamboat Night', EVENT_DATE], ['Karaoke', '2026-01-03'], ['Bubble tea run', '2026-01-10']]) {
    await page.goto('/events/new');
    await page.getByLabel('Title').fill(title);
    await page.getByLabel('Start date').fill(date);
    await page.getByLabel('Place').fill('SS15');
    await page.getByRole('button', { name: 'Create event' }).click();
    await page.waitForURL(/\/events\/[A-Za-z0-9]{12}$/);
  }
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Events' }).click();
  await expect(page.getByRole('region', { name: 'Coming up' }).getByRole('link', { name: /Steamboat Night/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Most recent' })).toHaveCount(0);
  await expectAccessible(page);

  await page.getByRole('link', { name: 'History' }).click();
  await expect(page).toHaveURL(/\/events\/history$/);
  await expect(page.getByRole('heading', { level: 1, name: 'History' })).toBeVisible();
  const recent = page.getByRole('region', { name: 'Most recent' });
  await expect(recent.getByRole('link', { name: /Bubble tea run/ })).toBeVisible();
  await expect(recent).toContainText('With Aina');
  await expect(recent).toContainText('No bills');
  await expect(page.getByRole('region', { name: 'Earlier' }).getByRole('link', { name: /Karaoke/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Coming up' })).toHaveCount(0);
  await expectAccessible(page);
  await page.getByRole('link', { name: '‹ Events' }).click();
  await expect(page).toHaveURL(/\/events$/);

  // On History, anywhere on the card opens the event, not only its title.
  await page.goto('/events/history');
  const card = (await page.getByRole('region', { name: 'Most recent' }).getByRole('link', { name: /Bubble tea run/ }).boundingBox())!;
  await page.mouse.click(card.x + card.width * 0.9, card.y + card.height * 0.6);
  await expect(page).toHaveURL(/\/events\/[A-Za-z0-9]{12}$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Bubble tea run' })).toBeVisible();
});
