import { test, expect } from '@playwright/test';
import { EVENT_DATE, daysAhead, joinedFriend, seedMember, signIn, uniqueEmail } from './helpers';
import { expectNoSidewaysScroll, useWideFont } from './sweep';

/**
 * A map link pasted as the place, a long email address, a name in one word: none of them says where it may break. Each used to hold
 * the page wider than a phone, so everything on it slid sideways under a thumb.
 */
const PLACE = 'https://www.google.com/maps/place/Restoran+Nasi+Kandar+Pelita+Jalan+Ampang/@3.1580937,101.7168542,17z';
const TITLE = 'Hippopotomonstrosesquippedaliophobiasupporters';
const NAME = 'Wolfeschlegelsteinhausenbergerdorffvoralternwaren1';

test('one long word wraps wherever it turns up, and no page scrolls sideways on a phone', async ({ browser, page }) => {
  await useWideFont(page);
  await signIn(page, uniqueEmail('averylongemailaddressthatgoesonandonandon'), NAME);
  await page.goto('/events/new');
  await page.getByLabel('Title').fill(TITLE);
  await page.getByLabel('Start date').fill(EVENT_DATE);
  await page.getByLabel('Start time').fill('19:00');
  await page.getByLabel('Place').fill(PLACE);
  await page.getByRole('button', { name: 'Create event' }).click();
  await page.waitForURL(/\/events\/[A-Za-z0-9]{12}$/);
  const event = new URL(page.url()).pathname;
  await seedMember(event.split('/')[2], `${NAME.slice(0, -1)}2`);

  // A bill by meal with someone on it who has a name like that and isn't on Kabooom.
  await page.goto(`${event}/bills/new`);
  await page.getByLabel('What it was').fill(TITLE);
  await page.getByLabel('Total').fill('12345.67');
  await page.getByLabel('By what each person ate').check();
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible();
  const bill = new URL(page.url()).pathname;
  await page.getByLabel('Name', { exact: true }).fill(`${NAME.slice(0, -1)}3`);
  await page.locator('.guest-form').getByLabel('Meal').fill('5000.00');
  await page.locator('.guest-form').getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('row', { name: /RM 5,000\.00/ })).toBeVisible();
  // Beside them, someone with a name as people have, whose meal waits with a note box and two buttons of its own.
  const faris = await joinedFriend(browser, page, new URL(event, page.url()).href, 'Muhammad Faris Iskandar');
  await faris.goto(bill);
  await faris.getByLabel('Your meal').fill('7000.00');
  await faris.getByRole('button', { name: 'Save' }).first().click();
  await expect(faris.locator('.your-status')).toHaveText('Waiting for approval');
  // An equal one, closed, for the Bills page and Home to list.
  await page.goto(`${event}/bills/new`);
  await page.getByLabel('What it was').fill(TITLE.toUpperCase());
  await page.getByLabel('Total').fill('9876.54');
  await page.getByLabel('Equally').check();
  await page.getByRole('button', { name: 'Save bill' }).click();
  await page.getByRole('button', { name: 'Close bill' }).click();
  await expect(page.getByRole('button', { name: 'Reopen bill' })).toBeVisible();
  const closed = new URL(page.url()).pathname;
  // An update, which says who wrote it.
  await page.goto(event);
  await page.getByText('Post an update', { exact: true }).click();
  await page.getByLabel("What's new").fill(PLACE);
  await page.getByRole('button', { name: 'Post and email everyone' }).click();
  await expect(page.locator('.update-list')).toContainText(NAME);
  // A date to vote on, ticked, so names are listed under it.
  await page.goto(event);
  await page.getByText('Vote on the date', { exact: true }).click();
  await page.getByLabel('Start date').fill(daysAhead(70));
  await page.getByRole('button', { name: 'Add a date' }).click();
  await page.getByRole('button', { name: 'I can make it' }).first().click();
  await expect(page.getByRole('button', { name: 'I can make it' }).first()).toHaveAttribute('aria-pressed', 'true');

  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['/', '/events', event, `${event}/edit`, `${event}/bills`, bill, `${bill}/edit`, closed, `/search?q=${TITLE.slice(0, 20)}`, '/notifications', '/account', '/account/edit']) {
      await test.step(`${path}, ${width} px`, async () => {
        await page.goto(path);
        await expectNoSidewaysScroll(page);
        // Names are listed in what folds away as well: who to remove, who takes over, the message for a chat.
        await page.locator('details').evaluateAll(folds => folds.forEach(fold => { (fold as HTMLDetailsElement).open = true; }));
        await expectNoSidewaysScroll(page);
      });
    }
  }
  // Making room for the one name doesn't break the other in the middle of a word: a word on two lines has two boxes.
  await page.goto(bill);
  const lines = await page.locator('.people th', { hasText: 'Muhammad' }).evaluate(cell => {
    const words = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT, node => node.textContent!.includes('Muhammad') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP).nextNode()!;
    const range = document.createRange();
    range.setStart(words, words.textContent!.indexOf('Muhammad'));
    range.setEnd(words, words.textContent!.indexOf('Muhammad') + 'Muhammad'.length);
    return range.getClientRects().length;
  });
  expect(lines, 'lines the word "Muhammad" takes').toBe(1);
});
