import { test, expect, type Page } from '@playwright/test';
import { expectAccessible, joinedFriend, newEventAsOrganiser, seedActivityLines, signIn, uniqueEmail } from './helpers';

/** Activity (spec §6.5): a To do you can act on, and a log of what you and your friends did. */

const todo = (page: Page) => page.getByRole('region', { name: 'To do' });
const log = (page: Page) => page.getByRole('region', { name: 'Log' });

test('an invitation can be answered from Activity, and both sides see it in the log', async ({ browser }) => {
  const fariq = await (await browser.newContext()).newPage();
  const fariqEmail = uniqueEmail('fariq');
  await signIn(fariq, fariqEmail, 'Fariq');
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  await host.getByLabel('Email addresses').fill(fariqEmail);
  await host.getByRole('button', { name: 'Send invitations' }).click();
  await expect(host.getByRole('status')).toHaveText('1 invited');

  await fariq.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Activity' }).click();
  await expect(fariq.getByRole('heading', { level: 1, name: 'Activity' })).toBeVisible();
  await expect(todo(fariq).getByRole('link', { name: /Steamboat Night/ })).toBeVisible();
  await expect(log(fariq)).toContainText('invited you to Steamboat Night.');
  await expectAccessible(fariq);
  await todo(fariq).getByRole('button', { name: 'Going' }).click();
  await expect(log(fariq)).toContainText('You joined Steamboat Night: Going.');
  await expect(fariq).toHaveURL(/\/activity$/);
  await expect(todo(fariq)).toHaveCount(0);

  await host.goto('/activity');
  await expect(log(host)).toContainText('Fariq joined Steamboat Night: Going.');
  await expect(log(host)).toContainText('You created Steamboat Night.');
  expect(eventUrl).toMatch(/\/events\//);
});

// Review #1: nothing on the nav said that something was waiting. The nav is kept across page changes, so the dot must follow them.
test("Activity's icon wears a dot while something is waiting on you, and it follows the page changes", async ({ browser }) => {
  const friendEmail = uniqueEmail('friend');
  const friend = await (await browser.newContext()).newPage();
  await signIn(friend, friendEmail, 'Fariq');
  const nav = friend.getByRole('navigation', { name: 'Main' });
  const bell = nav.getByRole('link', { name: /^Activity/ });
  // Nothing yet: no dot.
  await expect(bell).not.toHaveAttribute('data-todo');
  await expect(bell).toHaveAccessibleName('Activity');
  await expect(bell.locator('.dot')).toBeHidden();

  const host = await (await browser.newContext()).newPage();
  await newEventAsOrganiser(host);
  await host.getByLabel('Email addresses').fill(friendEmail);
  await host.getByRole('button', { name: 'Send invitations' }).click();
  await expect(host.getByRole('status')).toHaveText('1 invited');

  // A page change inside the app (no reload) brings the dot, and the name says why.
  await nav.getByRole('link', { name: 'Events' }).click();
  await expect(friend.getByRole('heading', { level: 1, name: 'Events' })).toBeVisible();
  await expect(bell).toHaveAttribute('data-todo', '');
  await expect(bell).toHaveAccessibleName('Activity, something is waiting for you');
  await expect(bell.locator('.dot')).toBeVisible();
  await expectAccessible(friend);

  // Answering takes the reason away, and the dot goes with it.
  await bell.click();
  await todo(friend).getByRole('button', { name: 'Going' }).click();
  await expect(todo(friend)).toHaveCount(0);
  await expect(bell).not.toHaveAttribute('data-todo');
  await expect(bell).toHaveAccessibleName('Activity');
  await expect(bell.locator('.dot')).toBeHidden();
});

// Review U6: three changes of answer were three lines, and every line that led somewhere was underlined.
test('a friend changing their answer is one line, and lines that lead somewhere are rows, not underlines', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const ben = await joinedFriend(browser, host, eventUrl, 'Ben');
  for (const answer of ['Maybe', "Can't go", 'Going']) {
    await ben.getByRole('button', { name: answer, exact: true }).click();
    await expect(ben.getByRole('button', { name: answer, exact: true })).toHaveAttribute('aria-pressed', 'true');
  }

  await host.goto('/activity');
  const changes = log(host).getByText(/^Ben changed from/);
  await expect(changes).toHaveCount(1);
  await expect(changes).toHaveText('Ben changed from Can\'t go to Going for Steamboat Night.');
  await expect(log(host).getByText('and 2 earlier changes')).toBeVisible();
  // The first answer is not a change: it stays as its own line.
  await expect(log(host).getByText('Ben joined Steamboat Night: Going.', { exact: true })).toBeVisible();

  const row = log(host).getByRole('link', { name: /Ben changed from/ });
  await expect(row).toHaveCSS('text-decoration-line', 'none');
  await expect(row.locator('.log-text')).toHaveCSS('text-decoration-line', 'none');
  expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expectAccessible(host);
});

test('money is settled from Activity, and a stale button is explained', async ({ browser }) => {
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

  await fariq.goto('/activity');
  await expect(todo(fariq)).toContainText('You owe Aina RM 10.00 for Boba run (Steamboat Night)');
  // What you owe is red, an arrow going out.
  await expect(todo(fariq).locator('svg[data-icon="arrow-up-right"].todo-icon.bad')).toHaveCount(1);
  await todo(fariq).getByRole('button', { name: "I've paid" }).click();
  await expect(log(fariq)).toContainText('You told Aina you paid RM 10.00 for Boba run.');
  await expect(fariq).toHaveURL(/\/activity$/);

  // Two copies of Activity: confirming in one leaves the other's button stale.
  const second = await host.context().newPage();
  await host.goto('/activity');
  await second.goto('/activity');
  await expect(todo(host)).toContainText('Fariq marked RM 10.00 for Boba run as paid to you');
  await expect(todo(host).locator('svg[data-icon="check-circle"].todo-icon')).toHaveCount(1);
  await todo(host).getByRole('button', { name: 'Got it' }).click();
  await expect(log(host)).toContainText("You confirmed Fariq's RM 10.00 for Boba run.");
  await expectAccessible(host);
  await todo(second).getByRole('button', { name: 'Got it' }).click();
  await expect(second.getByRole('alert')).toHaveText('This payment changed. Check it again.');
  await expect(second).toHaveURL(/\/activity(\?.*)?$/);

  // A line leads to its bill.
  await log(host).getByRole('link', { name: "You confirmed Fariq's RM 10.00 for Boba run." }).click();
  await expect(host).toHaveURL(/\/events\/[A-Za-z0-9]{12}\/bills\/[A-Za-z0-9]{12}$/);
  await expect(host.getByRole('heading', { level: 1, name: 'Boba run' })).toBeVisible();
});

test('a meal is approved from Activity', async ({ browser }) => {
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
  await fariq.goto('/activity');
  await expect(todo(fariq).getByRole('link', { name: 'Enter your meal on Haidilao SS15' }).locator('svg[data-icon="pencil"].todo-icon')).toHaveCount(1);
  await fariq.goto(host.url());
  await fariq.getByLabel('Your meal').fill('50.00');
  await fariq.getByRole('button', { name: 'Save' }).first().click();
  await expect(fariq.locator('.your-status')).toHaveText('Waiting for approval');

  await host.goto('/activity');
  await expect(todo(host)).toContainText('Fariq entered RM 50.00 on Haidilao SS15');
  await expect(todo(host).locator('svg[data-icon="check-circle"].todo-icon')).toHaveCount(1);
  await todo(host).getByRole('button', { name: 'Approve' }).click();
  await expect(log(host)).toContainText("You approved Fariq's meal on Haidilao SS15: RM 50.00.");
  await fariq.goto('/activity');
  await expect(log(fariq)).toContainText('Aina approved your meal on Haidilao SS15: RM 50.00.');
});

test('someone with nothing yet is told what Activity will show', async ({ page }) => {
  await signIn(page, uniqueEmail('quiet'), 'Sam');
  await page.goto('/activity');
  await expect(page.getByText('Nothing here yet. What you and your friends do in your events will show up here.')).toBeVisible();
  await expect(todo(page)).toHaveCount(0);
  await expectAccessible(page);
});

test('the log shows the newest 50 lines, and Show older shows the rest', async ({ page }) => {
  const email = uniqueEmail('busy');
  await signIn(page, email, 'Sam');
  await seedActivityLines(email, 52);
  await page.goto('/activity');
  await expect(log(page).getByRole('listitem')).toHaveCount(50);
  await expect(log(page).getByText('You created Old outing 52.', { exact: true })).toBeVisible();
  await expect(log(page).getByText('You created Old outing 3.', { exact: true })).toBeVisible();
  await expect(log(page).getByText('You created Old outing 2.', { exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Show older' }).click();
  await expect(page).toHaveURL(/\/activity\?before=\d+$/);
  await expect(log(page).getByRole('listitem')).toHaveCount(2);
  await expect(log(page).getByText('You created Old outing 2.', { exact: true })).toBeVisible();
  await expect(log(page).getByText('You created Old outing 1.', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Show older' })).toHaveCount(0);
  // Nonsense in the address shows the newest lines.
  await page.goto('/activity?before=nonsense');
  await expect(log(page).getByRole('listitem')).toHaveCount(50);
});

test('older lines come without the To do, with a way back to the newest', async ({ browser }) => {
  const sam = await (await browser.newContext()).newPage();
  const email = uniqueEmail('older');
  await signIn(sam, email, 'Sam');
  const host = await (await browser.newContext()).newPage();
  await newEventAsOrganiser(host);
  await host.getByLabel('Email addresses').fill(email);
  await host.getByRole('button', { name: 'Send invitations' }).click();
  await expect(host.getByRole('status')).toHaveText('1 invited');
  await seedActivityLines(email, 55);
  await sam.goto('/activity');
  await expect(todo(sam)).toBeVisible();
  await sam.getByRole('link', { name: 'Show older' }).click();
  await expect(sam).toHaveURL(/\/activity\?before=\d+$/);
  await expect(todo(sam)).toHaveCount(0);
  await expectAccessible(sam);
  await sam.getByRole('link', { name: 'Newest' }).click();
  await expect(sam).toHaveURL(/\/activity$/);
  await expect(todo(sam)).toBeVisible();
  // Past the oldest line: nothing older, not the first-time message.
  await sam.goto('/activity?before=1');
  await expect(log(sam).getByText('Nothing older.', { exact: true })).toBeVisible();
  await expect(sam.getByText('Nothing here yet.', { exact: false })).toHaveCount(0);
});
