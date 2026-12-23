import { test, expect, type Locator, type Page } from './test';
import { AINA, EVENT_DATE, expectAccessible, joinedFriend, newEventAsOrganiser } from './helpers';

/** Splitting a bill by item (split-by-item design): list what was ordered, tick what you had, and each meal follows. */

const ITEMS = 'Tom yum 30.00\nFried rice 20.00\nTeh tarik 6.00\nSatay 24.00';

/** Adds a by-meal bill on the event the page is on and opens it. Returns the bill's address. */
async function newBill(page: Page, eventUrl: string, title: string, total: string): Promise<string> {
  await page.goto(eventUrl);
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await page.getByLabel('What it was').fill(title);
  await page.getByLabel('Total').fill(total);
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  return page.url();
}

/** The payer lists the items. */
async function listItems(page: Page, lines = ITEMS): Promise<void> {
  await page.getByText('Split by item', { exact: true }).click();
  await page.getByLabel('Items, one to a line').fill(lines);
  await page.getByRole('button', { name: 'Add items' }).click();
}

/** Ticks exactly these items in "What you had" and saves, then waits for the page to show the new meal. */
async function tick(page: Page, names: string[], meal: string): Promise<void> {
  const form = page.locator('.claim-form');
  for (const name of ['Tom yum', 'Fried rice', 'Teh tarik', 'Satay']) {
    const box = form.getByRole('checkbox', { name: new RegExp(`^${name}\\b`) });
    if (names.includes(name)) await box.check(); else await box.uncheck();
  }
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(`Your meal ${meal}`)).toBeVisible();
}

test('a table splits a pot and its dishes from three phones, the payer approves, and the bill closes as typed meals would', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
  const mei = await joinedFriend(browser, aina, eventUrl, 'Mei');
  const billUrl = await newBill(aina, eventUrl, 'Haidilao SS15', '100.00');

  // Nothing is split by item until the payer says so: the meal box is there.
  await expect(aina.getByLabel('Your meal')).toBeVisible();
  await expect(aina.getByRole('heading', { level: 2, name: 'Items' })).toBeVisible();
  await listItems(aina);
  await expect(aina.getByText('4 items, RM 80.00.')).toBeVisible();
  // Now the meal comes from the ticks, so the box to type it in is gone.
  await expect(aina.getByLabel('Your meal')).toHaveCount(0);
  await expect(aina.getByText('Tick what you had, below.')).toBeVisible();
  await expectAccessible(aina);

  // Fariq ticks the pot and the rice: on his own the pot is all his, RM 30.00 and RM 20.00. Then Mei shares the pot.
  await fariq.goto(billUrl);
  await expect(fariq.getByLabel('Your meal')).toHaveCount(0);
  await tick(fariq, ['Tom yum', 'Fried rice'], 'RM 50.00');
  await expect(fariq.getByText('Waiting for approval').first()).toBeVisible();
  await mei.goto(billUrl);
  await tick(mei, ['Tom yum', 'Satay'], 'RM 39.00');
  await expectAccessible(mei);

  // The pot is RM 15.00 each now, so Fariq's meal has moved with it. His list shows who had what and what nobody has ticked.
  await fariq.reload();
  await expect(fariq.getByText('Your meal RM 35.00')).toBeVisible();
  await expect(fariq.locator('.item-list li', { hasText: 'Tom yum' }).locator('.item-who')).toHaveText('You and Mei');
  await expect(fariq.locator('.item-list li', { hasText: 'Teh tarik' }).locator('.item-who')).toHaveText('Nobody yet');
  await expect(fariq.getByText('RM 6.00 of it has not been ticked by anyone.')).toBeVisible();
  await expect(fariq.getByText(/What nobody ticks is shared like the service charge and tax/)).toBeVisible();

  // The payer approves Fariq at RM 35.00. Then she ticks the pot too: it is three ways now, so Fariq's meal moves and waits again.
  await aina.reload();
  await aina.getByRole('row', { name: /Fariq/ }).getByRole('button', { name: 'Approve' }).click();
  await expect(aina.getByRole('row', { name: /Fariq/ })).toContainText('Approved');
  await aina.locator('.claim-form').getByRole('checkbox', { name: /^Tom yum/ }).check();
  await aina.locator('.claim-form').getByRole('button', { name: 'Save' }).click();
  await expect(aina.getByText('Your meal RM 10.00')).toBeVisible();
  await expect(aina.getByRole('row', { name: /Fariq/ })).toContainText('RM 30.00');
  await expect(aina.getByRole('row', { name: /Fariq/ })).toContainText('Waiting');
  await expect(aina.getByRole('row', { name: /Mei/ })).toContainText('RM 34.00');

  // Both are waiting for her to look at what they now say; one tap, each as shown.
  await aina.getByRole('button', { name: 'Approve all waiting (2)' }).click();
  await expect(aina.getByRole('row', { name: /Fariq/ })).toContainText('Approved');
  await expect(aina.getByRole('row', { name: /Mei/ })).toContainText('Approved');
  await aina.getByRole('button', { name: 'Close bill' }).click();
  await expect(aina.getByRole('button', { name: 'Reopen bill' })).toBeVisible();

  // The same shares typed meals of RM 10.00, 30.00 and 34.00 give on RM 100.00: 13.51, 40.54 and 45.95.
  await fariq.goto(billUrl);
  await expect(fariq.getByText('Your share RM 40.54')).toBeVisible();
  await expect(fariq.getByText('(meal RM 30.00 + RM 10.54 of the rest)')).toBeVisible();
  await mei.goto(billUrl);
  await expect(mei.getByText('Your share RM 45.95')).toBeVisible();

  // And the page says what was on the bill, with each person's part.
  await fariq.getByText('What was on the bill (4)').click();
  const closed = fariq.locator('.bill-items-closed');
  await expect(closed.locator('li', { hasText: 'Tom yum' })).toContainText('You, Aina and Mei');
  await expect(closed.locator('li', { hasText: 'Tom yum' })).toContainText('Your part: RM 10.00 of RM 30.00, shared by 3');
  await expect(closed.locator('li', { hasText: 'Fried rice' })).toContainText('Your part: all of it');
  await expect(closed.locator('li', { hasText: 'Teh tarik' })).not.toContainText('Your part');
  await expectAccessible(fariq);
});

test('a list that cannot be read is refused with the line named, and what was typed stays', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  await newBill(aina, eventUrl, 'Dinner', '50.00');
  await listItems(aina, 'Tom yum 30.00\nRoti canai');
  await expect(aina.getByRole('alert').filter({ hasText: 'Line 2 ("Roti canai") needs a price at the end, like 12.50.' })).toBeVisible();
  await expect(aina.getByLabel('Items, one to a line')).toHaveValue('Tom yum 30.00\nRoti canai');
  await expect(aina.getByText('Items, one to a line')).toBeVisible();
  // Items that come to more than the bill are refused too.
  await aina.getByLabel('Items, one to a line').fill('Banquet 60.00');
  await aina.getByRole('button', { name: 'Add items' }).click();
  await expect(aina.getByRole('alert').filter({ hasText: "The items add up to RM 60.00, more than the bill's RM 50.00." })).toBeVisible();
  await expect(aina.getByLabel('Your meal')).toBeVisible();
});

test('the payer edits and removes items, ticks for someone not on Kabooom, and can stop splitting by item', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
  const billUrl = await newBill(aina, eventUrl, 'Hotpot', '100.00');
  await listItems(aina);

  // A guest is added with no meal box, and given items by the payer.
  await expect(aina.getByLabel(/^Their meal/)).toHaveCount(0);
  await aina.getByLabel('Name', { exact: true }).fill('Uncle Lim');
  await aina.getByRole('button', { name: 'Add', exact: true }).click();
  const lim = aina.getByRole('row', { name: /Uncle Lim/ });
  await expect(lim).toContainText('Not entered');
  await lim.getByText('Their items', { exact: true }).click();
  await lim.getByRole('checkbox', { name: /^Satay/ }).check();
  await lim.getByRole('checkbox', { name: /^Teh tarik/ }).check();
  await lim.getByRole('button', { name: 'Save' }).click();
  await expect(aina.getByRole('row', { name: /Uncle Lim/ })).toContainText('RM 30.00');
  await expect(aina.getByRole('row', { name: /Uncle Lim/ })).toContainText('Waiting');

  // A member's ticks, made for them by the payer, are approved at once.
  const fariqRow = aina.getByRole('row', { name: /Fariq/ });
  await fariqRow.getByText('Tick for them', { exact: true }).click();
  await fariqRow.getByRole('checkbox', { name: /^Fried rice/ }).check();
  await fariqRow.getByRole('button', { name: 'Save' }).click();
  await expect(aina.getByRole('row', { name: /Fariq/ })).toContainText('Approved');
  await expect(aina.getByRole('row', { name: /Fariq/ })).toContainText('RM 20.00');

  // Editing an item moves what is ticked: Satay becomes RM 40.00, and Uncle Lim's meal follows.
  await aina.getByText('Edit items', { exact: true }).click();
  await aina.getByLabel('Price of Satay').fill('40.00');
  await aina.getByRole('button', { name: 'Save Satay' }).click();
  await expect(aina.getByRole('row', { name: /Uncle Lim/ })).toContainText('RM 46.00');
  await expectAccessible(aina);
  // Removing the item takes its tick away.
  await aina.getByText('Edit items', { exact: true }).click();
  await aina.getByRole('button', { name: 'Remove Satay' }).click();
  // The meal itself: the row also lists the items he could tick, and one of those is RM 6.00 before and after.
  await expect(aina.getByRole('row', { name: /Uncle Lim/ }).locator('td.amount')).toHaveText('RM 6.00');

  // Stopping keeps every meal and brings the meal box back.
  await aina.getByText('Edit items', { exact: true }).click();
  await aina.locator('summary', { hasText: 'Stop splitting by item' }).click();
  await aina.getByRole('button', { name: 'Stop splitting by item' }).click();
  await expect(aina.getByLabel('Your meal')).toBeVisible();
  await expect(aina.getByRole('row', { name: /Uncle Lim/ })).toContainText('RM 6.00');
  await expect(aina.getByRole('row', { name: /Fariq/ })).toContainText('RM 20.00');
  await fariq.goto(billUrl);
  await expect(fariq.getByLabel('Your meal')).toBeVisible();
});

test('the payer has the items read off the receipt photo, checks them, and the table ticks from them', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
  // A bill with a photo: the fake reader reads its total, RM 275.50, and (when asked) seven items.
  await aina.goto(eventUrl);
  await aina.getByRole('link', { name: 'Add a bill' }).click();
  await aina.getByLabel('Receipt photo').setInputFiles('tests/fixtures/receipt.jpg');
  await expect(aina.getByLabel('Total')).toHaveValue('275.50');
  await aina.getByLabel('What it was').fill('Haidilao SS15');
  await aina.getByRole('button', { name: 'Save bill' }).click();
  await expect(aina.getByRole('heading', { level: 1, name: 'Haidilao SS15' })).toBeVisible();
  const billUrl = aina.url();

  await expect(aina.getByText('The photo is read by Google Gemini (privacy). You check what it read before anyone ticks anything.')).toBeVisible();
  await aina.getByRole('button', { name: 'Read the items from the receipt photo' }).click();
  await expect(aina.getByRole('status').filter({ hasText: 'Read 7 items from the receipt. Check them against the photo' })).toBeVisible();
  await expect(aina.getByText('7 items, RM 238.50.')).toBeVisible();
  await expect(aina.locator('.claim-form .item-list li', { hasText: 'Beef slices' })).toContainText('RM 62.00');
  // Nothing is ticked by it, and the button is gone: there are items now.
  await expect(aina.getByRole('button', { name: 'Read the items from the receipt photo' })).toHaveCount(0);
  await expect(aina.getByText('RM 238.50 of it has not been ticked by anyone.')).toBeVisible();
  await expectAccessible(aina);

  // A wrong price is corrected under Edit items, as the page says.
  await aina.getByText('Edit items', { exact: true }).click();
  await aina.getByLabel('Price of Beef slices').fill('64.00');
  await aina.getByRole('button', { name: 'Save Beef slices' }).click();
  await expect(aina.getByText('7 items, RM 240.50.')).toBeVisible();

  // Fariq ticks from the list it made.
  await fariq.goto(billUrl);
  await fariq.locator('.claim-form').getByRole('checkbox', { name: /^Beef slices/ }).check();
  await fariq.locator('.claim-form').getByRole('checkbox', { name: /^Drinks/ }).check();
  await fariq.locator('.claim-form').getByRole('button', { name: 'Save' }).click();
  await expect(fariq.getByText('Your meal RM 112.00')).toBeVisible();
});

/**
 * Scrolls an element to the middle of the screen. On a phone the nav floats over the bottom edge, and the way a test scrolls to a
 * button before clicking it can leave it under the nav, or under the bar that sticks to the top. Without script there is nothing
 * to slide out of the way, so the tests below put what they click where nothing floats.
 */
const centre = (target: Locator) => target.evaluate(element => element.scrollIntoView({ block: 'center' }));

// Plain forms all the way: no script is needed to split a bill.
test.describe('without JavaScript', () => {
  test.use({ storageState: AINA, javaScriptEnabled: false });

  test('the payer lists items and ticks what they had', async ({ page }) => {
    await page.goto('/events/new');
    await page.getByLabel('Title').fill('Supper');
    await page.getByLabel('Start date').fill(EVENT_DATE);
    await page.getByLabel('Place').fill('SS15');
    await page.getByRole('button', { name: 'Create event' }).click();
    await page.getByRole('link', { name: 'Add a bill' }).click();
    await page.getByLabel('What it was').fill('Mamak');
    await page.getByLabel('Total').fill('40.00');
    await page.getByRole('button', { name: 'Save bill' }).click();
    // Without script the folds are still folds; open them with a click, which needs none.
    const fold = page.getByText('Split by item', { exact: true });
    await centre(fold);
    await fold.click();
    await page.getByLabel('Items, one to a line').fill('Roti canai 8.00\nTeh tarik 4.50');
    const add = page.getByRole('button', { name: 'Add items' });
    await centre(add);
    await add.click();
    await expect(page.getByText('2 items, RM 12.50.')).toBeVisible();
    const roti = page.getByRole('checkbox', { name: /^Roti canai/ });
    await centre(roti);
    await roti.check();
    const save = page.locator('.claim-form').getByRole('button', { name: 'Save' });
    await centre(save);
    await save.click();
    await expect(page.getByText('Your meal RM 8.00')).toBeVisible();
  });
});
