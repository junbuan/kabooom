import { test, expect, type Browser, type Page, type Route } from '@playwright/test';
import { ageInvitations, invitedFriend, joinedFriend, mailArrives, mailsTo, newEventAsOrganiser, seedMember, seedPastEvents, signIn, uniqueEmail, inviteLinkFor, expectAccessible, daysAhead, EVENT_DATE, writtenWhen } from './helpers';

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

// Quick wins: New event has a way back without saving, like Edit event (the installed iPhone app has no Back button).
test('New event has a Cancel link back to Events', async ({ page }) => {
  await signIn(page, uniqueEmail('host'), 'Aina');
  await page.goto('/events/new');
  await page.getByRole('link', { name: 'Cancel' }).click();
  await expect(page).toHaveURL(/\/events$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Events' })).toBeVisible();
});

// Quick wins: links under an event's title to the sections further down, only for the sections the page has.
test('links under the title jump to the sections further down, and only to ones the page has', async ({ browser }) => {
  const { page, url } = await organiserWithEvent(browser);
  const jumps = (on: Page) => on.getByRole('list', { name: 'On this page' }).getByRole('link');
  // A brand-new event puts Invite your friends first, so there is no link down to it; the organiser can post an update.
  await expect(jumps(page)).toHaveText(['Updates', 'Bills', 'Members']);
  await expectAccessible(page);

  const fariq = await joinedFriend(browser, page, url, 'Fariq');
  await fariq.goto(url);
  // A member has no updates to post, and nothing to invite with until the organiser lets members share the link.
  await expect(jumps(fariq)).toHaveText(['Bills', 'Members']);
  await jumps(fariq).filter({ hasText: 'Members' }).click();
  await expect(fariq).toHaveURL(/#members-heading$/);
  await expect(fariq.getByRole('heading', { level: 2, name: 'Members' })).toBeInViewport();

  // With two in it, the invite sections move to the end, and the organiser gets a link down to them.
  await page.reload();
  await expect(jumps(page)).toHaveText(['Updates', 'Bills', 'Members', 'Invite']);
  await jumps(page).filter({ hasText: 'Invite' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Invite link' })).toBeInViewport();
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

// A signal that goes in the middle of a form used to open the page afresh, and everything typed went with it.
test("a form that can't be sent stays as it was typed, says so, and goes the second time", async ({ page }) => {
  await signIn(page, uniqueEmail('host'), 'Aina');
  await page.goto('/events/new');
  await page.getByLabel('Title').fill('Karaoke at Red Box');
  await page.getByLabel('Start date').fill(EVENT_DATE);
  await page.getByLabel('Start time').fill('19:00');
  await page.getByLabel('Place').fill('Pavilion KL');
  const noSignal = (route: Route) => (route.request().method() === 'POST' ? route.abort('internetdisconnected') : route.continue());
  await page.route('**/*', noSignal);
  const create = page.getByRole('button', { name: 'Create event' });
  await create.click();
  const message = page.getByRole('alert').filter({ hasText: "Couldn't reach Kabooom, so that may not have gone through. Check your connection and try again." });
  await expect(message).toBeInViewport();
  await expect(page).toHaveURL('/events/new');
  await expect(page.getByLabel('Title')).toHaveValue('Karaoke at Red Box');
  await expect(page.getByLabel('Place')).toHaveValue('Pavilion KL');
  // The bar across the top has gone, and the button is ready, with the keyboard still on it.
  await expect(page.locator('.nav-progress.active')).toHaveCount(0);
  await expect(create).toBeEnabled();
  await expect(create).toBeFocused();
  await expectAccessible(page);

  await page.unroute('**/*', noSignal);
  await create.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Karaoke at Red Box' })).toBeVisible();
  await expect(message).toHaveCount(0);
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

// A summary is a notice, and its colour agrees with its words: green only when somebody was invited.
test('an invitation summary is green when somebody was invited, amber when an address needs fixing and blue when there was nothing to do', async ({ browser }) => {
  const { page: host } = await organiserWithEvent(browser);
  const send = async (addresses: string) => {
    await host.getByLabel('Email addresses').fill(addresses);
    await host.getByRole('button', { name: 'Send invitations' }).click();
  };
  const friend = uniqueEmail('friend');
  await send('not-an-email');
  await expect(host.locator('.notice-warn', { hasText: '1 not a valid email' })).toBeVisible();
  await send(friend);
  await expect(host.locator('.notice-done', { hasText: '1 invited' })).toBeVisible();
  await send(friend);
  await expect(host.locator('.notice-info', { hasText: '1 already invited' })).toBeVisible();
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

// The event page was the one page of its group with no "‹" link back up.
test('an event opened from Events has a link back to Events, for a member and for someone only invited', async ({ browser, page }) => {
  const eventUrl = await newEventAsOrganiser(page);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Events' }).click();
  await page.getByRole('region', { name: 'Coming up' }).getByRole('link', { name: /Steamboat Night/ }).click();
  await expect(page).toHaveURL(eventUrl);
  const back = page.getByRole('link', { name: '‹ Events' });
  await expect(back).toHaveAttribute('href', '/events');
  await expectAccessible(page);
  // The page is a grid with a 44px gap: the link must sit close above the title, not leave a hole under it.
  const linkBox = (await back.boundingBox())!;
  const titleBox = (await page.getByRole('heading', { level: 1, name: 'Steamboat Night' }).boundingBox())!;
  const gap = titleBox.y - (linkBox.y + linkBox.height);
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(32);
  await back.click();
  await expect(page).toHaveURL(/\/events$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Events' })).toBeVisible();

  const friend = await invitedFriend(browser, page, eventUrl, 'Fariq');
  await expect(friend.getByRole('link', { name: '‹ Events' })).toHaveAttribute('href', '/events');
});

// Review F11: History stopped at 30 events and could not be taken further.
test('History shows the newest 30 and Show older adds the rest, landing where the new ones begin', async ({ page }) => {
  const email = uniqueEmail('host');
  await signIn(page, email, 'Aina');
  await seedPastEvents(email, 35);
  await page.goto('/events/history');
  const earlier = page.getByRole('region', { name: 'Earlier' });
  await expect(page.getByRole('region', { name: 'Most recent' }).getByRole('link', { name: /Old outing 35\b/ })).toBeVisible();
  // The newest is the card above, so 29 rows follow it: the 30 newest in all.
  await expect(earlier.getByRole('listitem')).toHaveCount(29);
  await expect(earlier.getByRole('link', { name: /Old outing 6\b/ })).toBeVisible();
  await expect(earlier.getByRole('link', { name: /Old outing 5\b/ })).toHaveCount(0);
  await expect(page.getByText('Only your 30 most recent past events are shown.')).toHaveCount(0);
  await expectAccessible(page);

  await page.getByRole('link', { name: 'Show older' }).click();
  await expect(page).toHaveURL(/\/events\/history\?shown=60#past-/);
  await expect(earlier.getByRole('listitem')).toHaveCount(34);
  await expect(earlier.getByRole('link', { name: /Old outing 1\b/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Show older' })).toHaveCount(0);
  // It lands on the last row that was there before, so the new ones are just below.
  await expect(earlier.getByRole('link', { name: /Old outing 6\b/ })).toBeInViewport();
  await expectAccessible(page);

  // Anything odd in the address shows the newest 30 again.
  await page.goto('/events/history?shown=banana');
  await expect(earlier.getByRole('listitem')).toHaveCount(29);
});

// Review #15: a group of 27 made the event page about 7,300 px tall on a phone.
test('a long list of members shows the first ten, and the rest are one tap away', async ({ browser }) => {
  const { page, url } = await organiserWithEvent(browser);
  const eventId = url.split('/').pop()!;
  for (let n = 1; n <= 14; n++) await seedMember(eventId, `Member ${String(n).padStart(2, '0')}`);
  await page.reload();
  const members = page.getByRole('region', { name: 'Members' });
  await expect(members.getByRole('heading', { level: 3, name: 'Going (15)' })).toBeVisible();
  // Aina and nine more show; Member 10 to 14 wait.
  await expect(members.locator('> div > ul.member-list > li')).toHaveCount(10);
  await expect(members.getByText('Member 09', { exact: true })).toBeVisible();
  await expect(members.getByText('Member 10', { exact: true })).toBeHidden();
  await expect(members.getByText('Show fewer')).toBeHidden();
  await members.getByText('Show 5 more').click();
  await expect(members.getByText('Member 14', { exact: true })).toBeVisible();
  await expect(members.getByText('Show fewer')).toBeVisible();
  await expect(members.getByText('Show 5 more')).toBeHidden();
  await expectAccessible(page);
  // The organiser's Remove is on the folded names too.
  await members.locator('li', { hasText: 'Member 14' }).getByText('Remove', { exact: true }).click();
  await expect(members.getByText('Remove Member 14 from Steamboat Night?')).toBeVisible();
  await members.getByText('Show fewer').click();
  await expect(members.getByText('Member 14', { exact: true })).toBeHidden();
});

// Review F6: a pending invitation said "Sent", and that was all the organiser could do about it.
test('the organiser can send an invitation again after ten minutes, take one back, and nudge everyone', async ({ browser }) => {
  const { page: host, url } = await organiserWithEvent(browser);
  const [a, b] = [uniqueEmail('first'), uniqueEmail('second')];
  await host.getByLabel('Email addresses').fill(`${a}, ${b}`);
  await host.getByRole('button', { name: 'Send invitations' }).click();
  await expect(host.getByRole('status')).toHaveText('2 invited');

  // Just sent: nothing can be resent yet, and nudging says so.
  await expect(host.getByRole('button', { name: `Resend ${a}` })).toHaveCount(0);
  await expect(host.getByText('An invitation can be sent again 10 minutes after it went out, with a new link.')).toBeVisible();
  await host.getByRole('button', { name: 'Nudge everyone' }).click();
  await expect(host.getByText('All 2 invitations were sent less than 10 minutes ago. Try again a little later.')).toBeVisible();
  // Nothing went out, and nothing is wrong: that is information, not a tick.
  await expect(host.locator('.notice-info', { hasText: 'Try again a little later.' })).toBeVisible();
  expect(await mailsTo(a, ' invited you to ')).toHaveLength(1);

  // Ten minutes on, each can go again, with a new link that replaces the old.
  await ageInvitations('11 minutes');
  await host.reload();
  const oldLink = await inviteLinkFor(a);
  await host.getByRole('button', { name: `Resend ${a}` }).click();
  await expect(host.getByRole('button', { name: `Resend ${a}` })).toHaveCount(0);
  await expect.poll(async () => (await mailsTo(a, ' invited you to ')).length).toBe(2);
  expect(await inviteLinkFor(a)).not.toBe(oldLink);

  // Nudging everyone sends only what is due: b, not a, who has just been sent one.
  await host.getByRole('button', { name: 'Nudge everyone' }).click();
  await expect(host.getByText('Sent 1 invitation again. 1 more was sent less than 10 minutes ago, so it was left.')).toBeVisible();
  await expect(host.locator('.notice-done', { hasText: 'Sent 1 invitation again.' })).toBeVisible();
  expect(await mailsTo(b, ' invited you to ')).toHaveLength(2);
  expect(await mailsTo(a, ' invited you to ')).toHaveLength(2);

  // Taking an invitation back asks first, removes it from the list, and its link stops working.
  const bLink = await inviteLinkFor(b);
  await host.getByRole('group').filter({ has: host.getByText(b) }).getByText('Remove', { exact: true }).click();
  await expectAccessible(host);
  await host.getByRole('button', { name: 'Take it back' }).click();
  await expect(host.getByText('Invitation taken back.')).toBeVisible();
  await expect(host.locator('.invite-email', { hasText: b })).toHaveCount(0);
  await expect(host.locator('.invite-email', { hasText: a })).toBeVisible();
  const visitor = await (await browser.newContext()).newPage();
  expect((await visitor.goto(bLink))?.status()).toBe(404);
  expect(url).toMatch(/\/events\//);
});

// Review F8: there was only Delete event, and it is refused while money is owed.
test('the organiser cancels an event after a confirmation, and everyone sees that it is cancelled', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const { newEventAsOrganiser } = await import('./helpers');
  const eventUrl = await newEventAsOrganiser(host, 'Aina');
  const link = await host.locator('[data-link-input]').inputValue();
  const friend = await joinedFriend(browser, host, eventUrl, 'Fariq');
  await friend.goto('/account');
  const friendEmail = (await friend.getByText(/^Signed in as Fariq · /).textContent())!.split(' · ')[1];
  await friend.goto('/events');
  await expect(friend.getByRole('region', { name: 'Coming up' }).getByRole('link', { name: /Steamboat Night/ })).toBeVisible();

  await host.goto(eventUrl);
  await host.getByText('Cancel event', { exact: true }).click();
  await expect(host.getByText(/Everyone in it is told, and it takes no more answers or invitations/)).toBeVisible();
  await host.getByRole('button', { name: 'Cancel for everyone' }).click();
  await expect(host.getByText('Event cancelled. Everyone in it has been told.')).toBeVisible();
  await expect(host.locator('.event-head').getByText('Cancelled', { exact: true })).toBeVisible();
  await expect(host.getByRole('link', { name: 'Edit event' })).toHaveCount(0);
  await expect(host.getByRole('heading', { name: 'Invite link' })).toHaveCount(0);
  await expect(host.getByRole('heading', { name: 'Invite by email' })).toHaveCount(0);
  await expect(host.getByText('Cancel event', { exact: true })).toHaveCount(0);
  // Its bills can still be added, and the event can still be deleted.
  await expect(host.getByRole('link', { name: 'Add a bill' })).toBeVisible();
  await expect(host.getByText('Delete event', { exact: true })).toBeVisible();
  await expectAccessible(host);

  // The friend sees it cancelled, can't answer, and has it in History instead of Coming up.
  await friend.goto(eventUrl);
  await expect(friend.getByText(/^This event was cancelled\./)).toBeVisible();
  await expect(friend.getByText('Answers are closed: this event was cancelled.')).toBeVisible();
  await expect(friend.getByRole('button', { name: 'Going' })).toHaveCount(0);
  await friend.goto('/events');
  await expect(friend.getByRole('region', { name: 'Coming up' }).getByRole('link', { name: /Steamboat Night/ })).toHaveCount(0);
  await friend.getByRole('link', { name: 'History' }).click();
  await expect(friend.getByRole('link', { name: /Steamboat Night/ }).getByText('Cancelled', { exact: true })).toBeVisible();
  await friend.goto('/notifications');
  await expect(friend.getByRole('region', { name: 'Recent' })).toContainText('Aina cancelled Steamboat Night.');
  expect((await mailArrives(friendEmail, 'Steamboat Night was cancelled')).text).toContain('Aina cancelled Steamboat Night.');

  // The shared link and the edit page know it too.
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(link);
  await expect(visitor.getByRole('heading', { name: 'This event was cancelled' })).toBeVisible();
  await host.goto(`${eventUrl}/edit`);
  await expect(host).toHaveURL(eventUrl);
});

// Review suggestion 5: the invitations sat below the plan, the bills and the members, so a first-time organiser scrolled for them.
test('a brand-new event puts the invitations first, and they go back down once someone has joined', async ({ browser }) => {
  const { page: host, url } = await organiserWithEvent(browser);
  const headings = () => host.locator('.event-page h2').allTextContents();
  await expect(host.getByRole('heading', { level: 2, name: 'Invite your friends' })).toBeVisible();
  let order = await headings();
  expect(order.indexOf('Invite your friends')).toBeLessThan(order.indexOf('Invite link'));
  expect(order.indexOf('Invite link')).toBeLessThan(order.indexOf('Invite by email'));
  expect(order.indexOf('Invite by email')).toBeLessThan(order.indexOf('Bills'));
  expect(order.indexOf('Bills')).toBeLessThan(order.indexOf('Members'));
  // Nothing is repeated: one link box, one email form.
  await expect(host.getByLabel('Email addresses')).toHaveCount(1);
  await expect(host.locator('[data-link-input]')).toHaveCount(1);
  await expectAccessible(host);

  await joinedFriend(browser, host, url, 'Fariq');
  await host.reload();
  await expect(host.getByRole('heading', { level: 2, name: 'Invite your friends' })).toHaveCount(0);
  order = await headings();
  expect(order.indexOf('Members')).toBeLessThan(order.indexOf('Invite link'));
  await expect(host.getByLabel('Email addresses')).toHaveCount(1);
});

// Review suggestion 14: in a big group the organiser isn't the only one who knows who to ask.
test('the organiser can let members share the invite link, and take that back', async ({ browser }) => {
  const { page: host, url } = await organiserWithEvent(browser);
  const friend = await joinedFriend(browser, host, url, 'Fariq');
  const linkSection = (page: Page) => page.getByRole('heading', { level: 2, name: 'Invite link' });

  // To start with the link is the organiser's alone, and the page says how to change that.
  await friend.reload();
  await expect(linkSection(friend)).toHaveCount(0);
  await host.reload();
  await expect(host.getByText('Only you see it.')).toBeVisible();
  await host.getByRole('link', { name: 'Let members share it' }).click();
  await expect(host.getByLabel('Members can share the invite link')).not.toBeChecked();
  await expectAccessible(host);

  // Ticking the box shows every member the same link, without the organiser's own tools.
  await host.getByLabel('Members can share the invite link').check();
  await host.getByRole('button', { name: 'Save changes' }).click();
  await expect(host).toHaveURL(url);
  await expect(host.getByText('Members can share it too.')).toBeVisible();
  await friend.reload();
  await expect(linkSection(friend)).toBeVisible();
  await expect(friend.locator('[data-link-input]')).toHaveValue(await host.locator('[data-link-input]').inputValue());
  await expect(friend.getByText('The organiser lets members share it.')).toBeVisible();
  await expect(friend.getByText('Reset link', { exact: true })).toHaveCount(0);
  await expect(friend.getByLabel('Email addresses')).toHaveCount(0);
  await expectAccessible(friend);

  // A save that fails keeps the box as it was ticked; unticking it takes the link away from members again.
  await host.goto(`${url}/edit`);
  await expect(host.getByLabel('Members can share the invite link')).toBeChecked();
  // Spaces only: the browser lets it through (the box isn't empty), and the server says why not.
  await host.getByLabel('Title').fill('   ');
  await host.getByLabel('Members can share the invite link').uncheck();
  await host.getByRole('button', { name: 'Save changes' }).click();
  await expect(host.getByText('Give the event a name.')).toBeVisible();
  await expect(host.getByLabel('Members can share the invite link')).not.toBeChecked();
  await host.getByLabel('Title').fill('Steamboat Night');
  await host.getByRole('button', { name: 'Save changes' }).click();
  await expect(host).toHaveURL(url);
  await friend.reload();
  await expect(linkSection(friend)).toHaveCount(0);
});

// Review suggestion 6: the place was plain text, and there was no way to put the date in a calendar.
test('the place opens a map search, and members can add the event to their calendar', async ({ browser }) => {
  const { page: host, url } = await organiserWithEvent(browser);
  const place = host.locator('.event-head').getByRole('link', { name: 'Haidilao SS15' });
  await expect(place).toHaveAttribute('href', 'https://www.google.com/maps/search/?api=1&query=Haidilao%20SS15');
  await expect(place).toHaveAttribute('target', '_blank');
  await expect(place).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(host.locator('.event-head .event-when')).toHaveText(`${writtenWhen({ startDate: EVENT_DATE, startTime: '19:00' })} · Haidilao SS15`);

  const calendar = host.getByRole('link', { name: 'Add to calendar' });
  const href = await calendar.getAttribute('href');
  expect(href).toBe(`${new URL(url).pathname}/event.ics`);
  const file = await host.request.get(href!);
  expect(file.status()).toBe(200);
  expect(file.headers()['content-type']).toBe('text/calendar; charset=utf-8');
  expect(file.headers()['content-disposition']).toBe('attachment; filename="steamboat-night.ics"');
  const text = await file.text();
  expect(text).toContain('BEGIN:VCALENDAR\r\n');
  expect(text).toContain('SUMMARY:Steamboat Night\r\n');
  expect(text).toContain('LOCATION:Haidilao SS15\r\n');
  expect(text).toMatch(/DTSTART:\d{8}T110000Z\r\n/);

  // Only members: someone invited who hasn't answered, and someone outside, get the same 404 as for no event.
  const friend = await joinedFriend(browser, host, url, 'Fariq');
  expect((await friend.request.get(href!)).status()).toBe(200);
  const outsider = await (await browser.newContext()).newPage();
  await signIn(outsider, uniqueEmail('outsider'), 'Sam');
  expect((await outsider.request.get(href!)).status()).toBe(404);
  const signedOut = await (await browser.newContext()).newPage();
  expect((await signedOut.request.get(new URL(href!, url).href, { maxRedirects: 0 })).status()).not.toBe(200);
});

test('there is nothing to add to a calendar while the date is being voted on, or once it is cancelled', async ({ browser }) => {
  const { page: host, url } = await organiserWithEvent(browser);
  const href = `${new URL(url).pathname}/event.ics`;
  await host.getByText('Vote on the date', { exact: true }).click();
  await host.getByLabel('Start date').fill(daysAhead(70));
  await host.getByRole('button', { name: 'Add a date' }).click();
  await expect(host.getByText('Pick this date', { exact: true })).toBeVisible();
  await expect(host.getByRole('link', { name: 'Add to calendar' })).toHaveCount(0);
  expect((await host.request.get(href)).status()).toBe(404);
  // Picking asks first, then ends the vote.
  await host.getByText('Pick this date', { exact: true }).click();
  await host.getByRole('button', { name: 'Yes, pick it' }).click();
  await expect(host.getByRole('link', { name: 'Add to calendar' })).toBeVisible();
  expect((await host.request.get(href)).status()).toBe(200);
  await host.getByText('Cancel event', { exact: true }).click();
  await host.getByRole('button', { name: 'Cancel for everyone' }).click();
  await expect(host.getByRole('link', { name: 'Add to calendar' })).toHaveCount(0);
  expect((await host.request.get(href)).status()).toBe(404);
});
