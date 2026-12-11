import { test, expect, type Page } from '@playwright/test';
import { expectAccessible, joinedFriend, newEventAsOrganiser, seedActivityLines, seedFreshNotifications, signIn, uniqueEmail } from './helpers';

/** Notifications (spec §6.5, once Activity): a To do you can act on, and what your friends did, the new ones marked. */

const todo = (page: Page) => page.getByRole('region', { name: 'To do' });
const recent = (page: Page) => page.getByRole('region', { name: 'Recent' });
const bell = (page: Page) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Notifications/ });

test('an invitation can be answered from Notifications, and both sides see it', async ({ browser }) => {
  const fariq = await (await browser.newContext()).newPage();
  const fariqEmail = uniqueEmail('fariq');
  await signIn(fariq, fariqEmail, 'Fariq');
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  await host.getByLabel('Email addresses').fill(fariqEmail);
  await host.getByRole('button', { name: 'Send invitations' }).click();
  await expect(host.getByRole('status')).toHaveText('1 invited');

  await fariq.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Notifications/ }).click();
  await expect(fariq.getByRole('heading', { level: 1, name: 'Notifications' })).toBeVisible();
  await expect(todo(fariq).getByRole('link', { name: /Steamboat Night/ })).toBeVisible();
  await expect(recent(fariq)).toContainText('invited you to Steamboat Night.');
  await expectAccessible(fariq);
  await todo(fariq).getByRole('button', { name: 'Going' }).click();
  await expect(fariq).toHaveURL(/\/notifications$/);
  await expect(todo(fariq)).toHaveCount(0);
  // What Fariq did himself isn't news: it is there only when he asks for it.
  await expect(recent(fariq)).not.toContainText('You joined Steamboat Night');
  await fariq.getByRole('link', { name: 'Show what I did too' }).click();
  await expect(fariq).toHaveURL(/\/notifications\?mine=1$/);
  await expect(recent(fariq)).toContainText('You joined Steamboat Night: Going.');
  await expect(recent(fariq)).toContainText('invited you to Steamboat Night.');
  await fariq.getByRole('link', { name: 'Hide what I did' }).click();
  await expect(recent(fariq)).not.toContainText('You joined Steamboat Night');

  await host.goto('/notifications');
  await expect(recent(host)).toContainText('Fariq joined Steamboat Night: Going.');
  await expect(recent(host)).not.toContainText('You created Steamboat Night.');
  await host.goto('/notifications?mine=1');
  await expect(recent(host)).toContainText('You created Steamboat Night.');
  expect(eventUrl).toMatch(/\/events\//);
});

// Review #1: nothing on the nav said that something was waiting. The nav is kept across page changes, so the bell must follow them.
test("the bell counts what is new and wears a dot while something waits, and both follow the page changes", async ({ browser }) => {
  const friendEmail = uniqueEmail('friend');
  const friend = await (await browser.newContext()).newPage();
  await signIn(friend, friendEmail, 'Fariq');
  const nav = friend.getByRole('navigation', { name: 'Main' });
  // Nothing yet: no dot, no count.
  await expect(bell(friend)).not.toHaveAttribute('data-todo');
  await expect(bell(friend)).not.toHaveAttribute('data-unread');
  await expect(bell(friend)).toHaveAccessibleName('Notifications');
  await expect(bell(friend).locator('.dot')).toBeHidden();
  await expect(bell(friend).locator('.badge')).toBeHidden();

  const host = await (await browser.newContext()).newPage();
  await newEventAsOrganiser(host);
  await host.getByLabel('Email addresses').fill(friendEmail);
  await host.getByRole('button', { name: 'Send invitations' }).click();
  await expect(host.getByRole('status')).toHaveText('1 invited');

  // A page change inside the app (no reload) brings the count, and the name says why.
  await nav.getByRole('link', { name: 'Events' }).click();
  await expect(friend.getByRole('heading', { level: 1, name: 'Events' })).toBeVisible();
  await expect(bell(friend)).toHaveAttribute('data-unread', '1');
  await expect(bell(friend)).toHaveAttribute('data-todo', '');
  await expect(bell(friend)).toHaveAccessibleName('Notifications, 1 new, something is waiting for you');
  await expect(bell(friend).locator('.badge')).toBeVisible();
  await expect(bell(friend).locator('.badge')).toHaveText('1');
  await expect(bell(friend).locator('.dot')).toBeHidden();
  await expectAccessible(friend);

  // Looking at them clears the count, and what still waits keeps the dot.
  await bell(friend).click();
  await expect(recent(friend).locator('.notif[data-unread]')).toHaveCount(1);
  await expect(bell(friend)).not.toHaveAttribute('data-unread');
  await expect(bell(friend)).toHaveAccessibleName('Notifications, something is waiting for you');
  await expect(bell(friend).locator('.dot')).toBeVisible();
  await expect(bell(friend).locator('.badge')).toBeHidden();

  // Answering takes the reason away, and the dot goes with it.
  await todo(friend).getByRole('button', { name: 'Going' }).click();
  await expect(todo(friend)).toHaveCount(0);
  await expect(bell(friend)).not.toHaveAttribute('data-todo');
  await expect(bell(friend)).toHaveAccessibleName('Notifications');
  await expect(bell(friend).locator('.dot')).toBeHidden();

  // Seen is seen: the next visit shows them as ordinary.
  await friend.reload();
  await expect(recent(friend).locator('.notif[data-unread]')).toHaveCount(0);
  await expect(recent(friend)).toContainText('invited you to Steamboat Night.');
});

test('a page fetched without being looked at, as hovering the nav does, marks nothing as seen', async ({ browser }) => {
  const friendEmail = uniqueEmail('prefetch');
  const friend = await (await browser.newContext()).newPage();
  await signIn(friend, friendEmail, 'Fariq');
  const host = await (await browser.newContext()).newPage();
  await newEventAsOrganiser(host);
  await host.getByLabel('Email addresses').fill(friendEmail);
  await host.getByRole('button', { name: 'Send invitations' }).click();
  await expect(host.getByRole('status')).toHaveText('1 invited');

  // The browser's own prefetch reads the page and runs none of it.
  const fetched = await friend.request.get('/notifications');
  expect(fetched.ok()).toBe(true);
  expect(await fetched.text()).toContain('invited you to Steamboat Night.');
  await friend.goto('/');
  await expect(bell(friend)).toHaveAttribute('data-unread', '1');
});

test('Mark all as read clears the count without a script', async ({ browser }) => {
  const friendEmail = uniqueEmail('nojs');
  const context = await browser.newContext({ javaScriptEnabled: false });
  const friend = await context.newPage();
  // Signing in needs the script, so sign in with it and carry the session over.
  const scripted = await (await browser.newContext()).newPage();
  await signIn(scripted, friendEmail, 'Fariq');
  await context.addCookies(await scripted.context().cookies());
  const host = await (await browser.newContext()).newPage();
  await newEventAsOrganiser(host);
  await host.getByLabel('Email addresses').fill(friendEmail);
  await host.getByRole('button', { name: 'Send invitations' }).click();
  await expect(host.getByRole('status')).toHaveText('1 invited');

  await friend.goto('/notifications');
  await expect(bell(friend)).toHaveAttribute('data-unread', '1');
  await expect(recent(friend).locator('.notif[data-unread]')).toHaveCount(1);
  await friend.getByRole('button', { name: 'Mark all as read' }).click();
  await expect(friend).toHaveURL(/\/notifications$/);
  await expect(bell(friend)).not.toHaveAttribute('data-unread');
  await expect(recent(friend).locator('.notif[data-unread]')).toHaveCount(0);
  await expect(friend.getByRole('button', { name: 'Mark all as read' })).toHaveCount(0);
  await context.close();
});

test('the old address of Notifications leads to the new one', async ({ page }) => {
  await signIn(page, uniqueEmail('old'), 'Sam');
  await page.goto('/activity');
  await expect(page).toHaveURL(/\/notifications$/);
  await page.goto('/activity?before=5');
  await expect(page).toHaveURL(/\/notifications\?before=5$/);
});

// Review U6: three changes of answer were three lines, and every line that led somewhere was underlined.
test('a friend changing their answer is one notification, and ones that lead somewhere are cards, not underlines', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const ben = await joinedFriend(browser, host, eventUrl, 'Ben');
  for (const answer of ['Maybe', "Can't go", 'Going']) {
    await ben.getByRole('button', { name: answer, exact: true }).click();
    await expect(ben.getByRole('button', { name: answer, exact: true })).toHaveAttribute('aria-pressed', 'true');
  }

  await host.goto('/notifications');
  const changes = recent(host).getByText(/^Ben changed from/);
  await expect(changes).toHaveCount(1);
  await expect(changes).toHaveText('Ben changed from Can\'t go to Going for Steamboat Night.');
  await expect(recent(host).getByText('and 2 earlier changes')).toBeVisible();
  // The first answer is not a change: it stays as its own notification.
  await expect(recent(host).getByText('Ben joined Steamboat Night: Going.', { exact: true })).toBeVisible();

  const card = recent(host).getByRole('link', { name: /Ben changed from/ });
  await expect(card).toHaveCSS('text-decoration-line', 'none');
  await expect(card.locator('.notif-text')).toHaveCSS('text-decoration-line', 'none');
  expect((await card.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expectAccessible(host);
});

test('money is settled from Notifications, and a stale button is explained', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const fariq = await joinedFriend(browser, host, eventUrl, 'Fariq');
  await host.goto(eventUrl);
  await host.getByRole('link', { name: 'Add a bill' }).click();
  await host.getByLabel('What it was').fill('Boba run');
  await host.getByLabel('Total').fill('20.00');
  await host.getByLabel('Equally').check();
  await host.getByRole('button', { name: 'Save bill' }).click();
  // Split equally, nobody waits to be approved: their status is words alone, with no icon.
  await expect(host.getByRole('row', { name: /Fariq/ }).locator('.status')).toHaveText('On this bill');
  await expect(host.getByRole('row', { name: /Fariq/ }).locator('.status svg')).toHaveCount(0);
  await host.getByRole('button', { name: 'Close bill' }).click();
  await expect(host.getByText('Fariq RM 10.00')).toBeVisible();

  await fariq.goto('/notifications');
  await expect(todo(fariq)).toContainText('You owe Aina RM 10.00 for Boba run (Steamboat Night)');
  // What you owe is red, an arrow going out.
  await expect(todo(fariq).locator('svg[data-icon="arrow-up-right"].todo-icon.bad')).toHaveCount(1);
  await expect(recent(fariq)).toContainText('Aina closed Boba run: your share is RM 10.00.');
  await todo(fariq).getByRole('button', { name: "I've paid" }).click();
  // The item is gone once the click has gone through, and not before: only then go on.
  await expect(todo(fariq)).toHaveCount(0);
  await fariq.goto('/notifications?mine=1');
  await expect(recent(fariq)).toContainText('You told Aina you paid RM 10.00 for Boba run.');

  // Two copies of Notifications: confirming in one leaves the other's button stale.
  const second = await host.context().newPage();
  await host.goto('/notifications');
  await second.goto('/notifications');
  await expect(todo(host)).toContainText('Fariq marked RM 10.00 for Boba run as paid to you');
  await expect(todo(host).locator('svg[data-icon="check-circle"].todo-icon')).toHaveCount(1);
  await todo(host).getByRole('button', { name: 'Got it' }).click();
  await expect(todo(host)).toHaveCount(0);
  await host.goto('/notifications?mine=1');
  await expect(recent(host)).toContainText("You confirmed Fariq's RM 10.00 for Boba run.");
  await expectAccessible(host);
  await todo(second).getByRole('button', { name: 'Got it' }).click();
  await expect(second.getByRole('alert')).toHaveText('This payment changed. Check it again.');
  await expect(second).toHaveURL(/\/notifications(\?.*)?$/);

  // A notification leads to its bill.
  await recent(host).getByRole('link', { name: "You confirmed Fariq's RM 10.00 for Boba run." }).click();
  await expect(host).toHaveURL(/\/events\/[A-Za-z0-9]{12}\/bills\/[A-Za-z0-9]{12}$/);
  await expect(host.getByRole('heading', { level: 1, name: 'Boba run' })).toBeVisible();
});

test('a meal is approved from Notifications', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const fariq = await joinedFriend(browser, host, eventUrl, 'Fariq');
  await host.goto(eventUrl);
  await host.getByRole('link', { name: 'Add a bill' }).click();
  await host.getByLabel('What it was').fill('Haidilao SS15');
  await host.getByLabel('Total').fill('275.50');
  await host.getByRole('button', { name: 'Save bill' }).click();
  await expect(host.getByRole('heading', { level: 1, name: 'Haidilao SS15' })).toBeVisible();
  // A to-do that opens the bill wears its icon too: a pencil for the meal Fariq has yet to enter.
  await fariq.goto('/notifications');
  await expect(todo(fariq).getByRole('link', { name: 'Enter your meal on Haidilao SS15' }).locator('svg[data-icon="pencil"].todo-icon')).toHaveCount(1);
  await fariq.goto(host.url());
  await fariq.getByLabel('Your meal').fill('50.00');
  await fariq.getByRole('button', { name: 'Save' }).first().click();
  await expect(fariq.locator('.your-status')).toHaveText('Waiting for approval');

  await host.goto('/notifications');
  await expect(todo(host)).toContainText('Fariq entered RM 50.00 on Haidilao SS15');
  await expect(todo(host).locator('svg[data-icon="check-circle"].todo-icon')).toHaveCount(1);
  await todo(host).getByRole('button', { name: 'Approve' }).click();
  // The meal is off the To do once the click has gone through (her own meal is still to enter), and not before: only then go on.
  await expect(todo(host)).not.toContainText('Fariq entered RM 50.00');
  await host.goto('/notifications?mine=1');
  await expect(recent(host)).toContainText("You approved Fariq's meal on Haidilao SS15: RM 50.00.");
  await fariq.goto('/notifications');
  await expect(recent(fariq)).toContainText('Aina approved your meal on Haidilao SS15: RM 50.00.');
});

test('someone with nothing yet is told what Notifications will show', async ({ page }) => {
  await signIn(page, uniqueEmail('quiet'), 'Sam');
  await page.goto('/notifications');
  await expect(page.getByText("Nothing yet. When friends invite you, change plans or settle up, you'll see it here.")).toBeVisible();
  await expect(todo(page)).toHaveCount(0);
  await expectAccessible(page);
});

test('it shows the newest 50, and Show older shows the rest', async ({ page }) => {
  const email = uniqueEmail('busy');
  await signIn(page, email, 'Sam');
  await seedActivityLines(email, 52);
  await page.goto('/notifications');
  await expect(recent(page).locator('.notif')).toHaveCount(50);
  await expect(recent(page).getByText('Mei created Old outing 52.', { exact: true })).toBeVisible();
  await expect(recent(page).getByText('Mei created Old outing 3.', { exact: true })).toBeVisible();
  await expect(recent(page).getByText('Mei created Old outing 2.', { exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Show older' }).click();
  await expect(page).toHaveURL(/\/notifications\?before=\d+$/);
  await expect(recent(page).locator('.notif')).toHaveCount(2);
  await expect(recent(page).getByText('Mei created Old outing 2.', { exact: true })).toBeVisible();
  await expect(recent(page).getByText('Mei created Old outing 1.', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Show older' })).toHaveCount(0);
  // Nonsense in the address shows the newest.
  await page.goto('/notifications?before=nonsense');
  await expect(recent(page).locator('.notif')).toHaveCount(50);
});

test('older ones come without the To do, with a way back to the newest', async ({ browser }) => {
  const sam = await (await browser.newContext()).newPage();
  const email = uniqueEmail('older');
  await signIn(sam, email, 'Sam');
  const host = await (await browser.newContext()).newPage();
  await newEventAsOrganiser(host);
  await host.getByLabel('Email addresses').fill(email);
  await host.getByRole('button', { name: 'Send invitations' }).click();
  await expect(host.getByRole('status')).toHaveText('1 invited');
  await seedActivityLines(email, 55);
  await sam.goto('/notifications');
  await expect(todo(sam)).toBeVisible();
  await sam.getByRole('link', { name: 'Show older' }).click();
  await expect(sam).toHaveURL(/\/notifications\?before=\d+$/);
  await expect(todo(sam)).toHaveCount(0);
  await expectAccessible(sam);
  await sam.getByRole('link', { name: 'Newest' }).click();
  await expect(sam).toHaveURL(/\/notifications$/);
  await expect(todo(sam)).toBeVisible();
  // Past the oldest one: nothing older, not the first-time message.
  await sam.goto('/notifications?before=1');
  await expect(recent(sam).getByText('Nothing older.', { exact: true })).toBeVisible();
  await expect(sam.getByText('Nothing yet.', { exact: false })).toHaveCount(0);
});

test('only the notifications on a page are marked seen: older ones stay new until their page is opened', async ({ browser }) => {
  const sam = await (await browser.newContext()).newPage();
  const email = uniqueEmail('range');
  await signIn(sam, email, 'Sam');
  // 55 new ones, from Mei.
  await seedFreshNotifications(email, 55);
  await sam.goto('/notifications');
  // The page shows 50 as new, and marks those 50: the bell counts down to the five it didn't show.
  await expect(recent(sam).locator('.notif[data-unread]')).toHaveCount(50);
  await expect(bell(sam)).toHaveAttribute('data-unread', '5');
  await sam.getByRole('link', { name: 'Show older' }).click();
  await expect(recent(sam).locator('.notif[data-unread]')).toHaveCount(5);
  await expect(bell(sam)).not.toHaveAttribute('data-unread');
});
