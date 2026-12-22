import { test, expect, type Browser, type Page } from '@playwright/test';
import { expectAccessible, joinedFriend, newEventAsOrganiser, seedMember, signIn, uniqueEmail } from './helpers';

const NOT_A_PHOTO = "That photo can't be used. Try another.";

/** Adds "Haidilao SS15", RM 275.50, split by meal, from the event page. Leaves the page on the new bill. */
async function addBill(page: Page, eventUrl: string): Promise<string> {
  await page.goto(eventUrl);
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await page.getByLabel('What it was').fill('Haidilao SS15');
  await page.getByLabel('Total').fill('275.50');
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Haidilao SS15' })).toBeVisible();
  return page.url();
}

async function organiser(browser: Browser): Promise<{ page: Page; eventUrl: string; eventId: string }> {
  const page = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(page);
  return { page, eventUrl, eventId: new URL(eventUrl).pathname.split('/')[2] };
}

// Review F4: choosing a photo replaced the total someone had already typed.
test('a total typed before choosing a photo is kept, and the receipt\'s can be taken instead', async ({ page }) => {
  await newEventAsOrganiser(page);
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await page.getByLabel('Total').fill('150.00');
  await page.getByLabel('Receipt photo').setInputFiles('tests/fixtures/receipt.jpg');
  const status = page.getByRole('status');
  await expect(status).toContainText("Read RM 275.50 at Test Restaurant, but you'd typed 150.00, so that's still there.");
  await expect(page.getByLabel('Total')).toHaveValue('150.00');
  await expect(page.getByLabel('What it was')).toHaveValue('Test Restaurant');
  await status.getByRole('button', { name: "Use the receipt's total" }).click();
  await expect(page.getByLabel('Total')).toHaveValue('275.50');
  await expect(status).toHaveText('Using RM 275.50 at Test Restaurant. Check it before saving.');
  // A second photo may replace a total the form filled in, but never one the person has typed since.
  await page.getByLabel('Receipt photo').setInputFiles('tests/fixtures/receipt.jpg');
  await expect(status).toHaveText('Read RM 275.50 at Test Restaurant. Check it before saving.');
  await page.getByLabel('Total').fill('300.00');
  await page.getByLabel('Receipt photo').setInputFiles('tests/fixtures/receipt.jpg');
  await expect(status).toContainText("but you'd typed 300.00");
  await expect(page.getByLabel('Total')).toHaveValue('300.00');
});

test('adds a bill from a receipt photo, read by the (fake) reader', async ({ page }) => {
  const eventUrl = await newEventAsOrganiser(page);
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await expect(page.getByText('Receipt photos are read by Google Gemini.')).toBeVisible();
  await page.getByLabel('Receipt photo').setInputFiles('tests/fixtures/receipt.jpg');
  await expect(page.getByRole('status')).toHaveText('Read RM 275.50 at Test Restaurant. Check it before saving.');
  await expect(page.getByLabel('Total')).toHaveValue('275.50');
  await expect(page.getByLabel('What it was')).toHaveValue('Test Restaurant');
  await expectAccessible(page);
  await page.getByLabel('What it was').fill('Haidilao SS15');
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Haidilao SS15' })).toBeVisible();
  await expect(page.getByText('Paid by you · Split by what each person ate · Open')).toBeVisible();
  const photo = await page.request.get(page.url() + '/photo');
  expect(photo.headers()['content-type']).toBe('image/jpeg');
  expect(photo.headers()['x-content-type-options']).toBe('nosniff');
  await expectAccessible(page);
  await page.goto(eventUrl);
  await expect(page.getByText('Haidilao SS15 · RM 275.50 · paid by Aina')).toBeVisible();
});

test("a file that isn't a photo is refused", async ({ browser, page }) => {
  const eventUrl = await newEventAsOrganiser(page);
  const fake = { name: 'receipt.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('<!doctype html><title>Not a receipt</title>') };
  // In the browser: the photo can't be opened, so it's cleared before anything is sent.
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await page.getByLabel('Receipt photo').setInputFiles(fake);
  await expect(page.getByRole('status')).toHaveText(NOT_A_PHOTO);
  await expect(page.getByLabel('Receipt photo')).toHaveValue('');

  // Without scripts the file is posted as it is, and the server refuses it, keeping what was typed.
  const noScripts = await (await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() })).newPage();
  await noScripts.goto(eventUrl + '/bills/new');
  await noScripts.getByLabel('Receipt photo').setInputFiles(fake);
  await noScripts.getByLabel('What it was').fill('Haidilao SS15');
  await noScripts.getByLabel('Total').fill('275.50');
  await noScripts.getByRole('button', { name: 'Save bill' }).click();
  await expect(noScripts.getByText(NOT_A_PHOTO)).toBeVisible();
  await expect(noScripts.getByLabel('Total')).toHaveValue('275.50');
});

test('meals wait for approval, and changes or a send-back are clear to both sides', async ({ browser }) => {
  const { page: aina, eventUrl } = await organiser(browser);
  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
  const billUrl = await addBill(aina, eventUrl);

  await fariq.goto(billUrl);
  await fariq.getByLabel('Your meal').fill('50.00');
  await fariq.getByRole('button', { name: 'Save' }).first().click();
  // You aren't a row in the list: your own status sits beside your meal box.
  await expect(fariq.locator('.your-status')).toHaveText('Waiting for approval');

  await aina.reload();
  await aina.getByRole('row', { name: /Fariq/ }).getByRole('button', { name: 'Approve' }).click();
  await expect(aina.getByRole('row', { name: /Fariq/ })).toContainText('Approved');
  // Each step wears its icon beside the words: approved a tick, waiting a clock, sent back an alert.
  await expect(aina.getByRole('row', { name: /Fariq/ }).locator('.status svg[data-icon="check"]')).toHaveCount(1);
  await expect(aina.getByText('Not yet claimed RM 225.50')).toBeVisible();

  await fariq.reload();
  await fariq.getByLabel('Your meal').fill('55.00');
  await fariq.getByRole('button', { name: 'Save' }).first().click();
  // You aren't a row in the list: your own status sits beside your meal box.
  await expect(fariq.locator('.your-status')).toHaveText('Waiting for approval');

  await aina.reload();
  await expect(aina.getByText('Waiting for approval RM 55.00')).toBeVisible();
  const row = aina.getByRole('row', { name: /Fariq/ });
  await row.getByLabel('Note').fill('you also had the drink');
  await row.getByRole('button', { name: 'Send back' }).click();
  await expect(aina.getByRole('row', { name: /Fariq/ })).toContainText('Sent back');
  await expect(aina.getByRole('row', { name: /Fariq/ }).locator('.status svg[data-icon="alert"]')).toHaveCount(1);
  // A member sees how to pay the payer, or that there's nothing set yet.
  await fariq.reload();
  await fariq.getByText('Payment details', { exact: true }).click();
  await expect(fariq.getByText("Aina hasn't added payment details yet.")).toBeVisible();

  await fariq.goto(eventUrl);
  await expect(fariq.getByText('Sent back: you also had the drink')).toBeVisible();
  await fariq.goto(billUrl);
  await expect(fariq.getByText('you also had the drink')).toBeVisible();
  await expectAccessible(fariq);
});

test('the payer adds someone not on Kabooom and marks a member off', async ({ browser }) => {
  const { page, eventUrl, eventId } = await organiser(browser);
  await seedMember(eventId, 'Mei');
  await addBill(page, eventUrl);
  await page.getByLabel('Name', { exact: true }).fill('Uncle Lim');
  await page.getByLabel('Their meal').fill('30.00');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  // Someone not on Kabooom waits for approval like everyone else.
  await expect(page.getByRole('row', { name: /Uncle Lim/ })).toContainText('Waiting · not on Kabooom');
  await expect(page.getByRole('row', { name: /Uncle Lim/ }).locator('.status svg[data-icon="clock"]')).toHaveCount(1);
  await expect(page.getByRole('row', { name: /Uncle Lim/ }).getByRole('button', { name: 'Send back' })).toHaveCount(0);
  await page.getByRole('row', { name: /Uncle Lim/ }).getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByRole('row', { name: /Uncle Lim/ })).toContainText('Approved · not on Kabooom');
  await expect(page.getByRole('row', { name: /Uncle Lim/ }).locator('.status svg[data-icon="check"]')).toHaveCount(1);
  await expect(page.getByRole('row', { name: /Aina/ })).toHaveCount(0);
  await page.getByRole('row', { name: /Mei/ }).getByRole('button', { name: 'Not on this bill' }).click();
  await expect(page.getByRole('row', { name: /Mei/ })).toContainText('Not on this bill');
  await expect(page.getByRole('row', { name: /Mei/ }).getByRole('button', { name: 'Put back' })).toBeVisible();
  await expectAccessible(page);
});

test('someone not on Kabooom joins an equal split with only a name, and is asked for a meal once the bill is split by meal', async ({ browser }) => {
  const { page, eventUrl } = await organiser(browser);
  await page.goto(eventUrl);
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await page.getByLabel('What it was').fill('Taxi');
  await page.getByLabel('Total').fill('40.00');
  await page.getByRole('radio', { name: 'Equally' }).check();
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Taxi' })).toBeVisible();
  // Splitting equally asks nobody what they ate.
  await expect(page.getByLabel('Their meal')).toHaveCount(0);
  await page.getByLabel('Name', { exact: true }).fill('Uncle Lim');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const row = page.getByRole('row', { name: /Uncle Lim/ });
  await expect(row).toBeVisible();
  await expect(row.getByLabel('Meal for Uncle Lim')).toHaveCount(0);

  await page.getByLabel('More actions').click();
  await page.getByRole('link', { name: 'Edit' }).click();
  await page.getByRole('radio', { name: 'By what each person ate' }).check();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(row).toContainText('Not entered · not on Kabooom');
  await expectAccessible(page);
  await row.getByLabel('Meal for Uncle Lim').fill('15.00');
  await row.getByRole('button', { name: 'Enter for them' }).click();
  await expect(row).toContainText('Waiting · not on Kabooom');
  await expect(row).toContainText('15.00');
});

test("the payer edits a bill, and the total can't drop below a meal", async ({ browser }) => {
  const { page, eventUrl } = await organiser(browser);
  await addBill(page, eventUrl);
  await page.getByLabel('Your meal').fill('60.00');
  await page.getByRole('button', { name: 'Save' }).first().click();
  await expect(page.locator('.your-status')).toHaveText('Approved');
  await page.getByLabel('More actions').click();
  await page.getByRole('link', { name: 'Edit' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Edit bill' })).toBeVisible();
  await expect(page.getByLabel('Total')).toHaveValue('275.50');
  await expectAccessible(page);
  await page.getByLabel('Total').fill('50.00');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText("Aina's meal (RM 60.00) is more than that. Send it back first.")).toBeVisible();
  await expect(page.getByLabel('Total')).toHaveValue('50.00');
  await expectAccessible(page);
  await page.getByLabel('What it was').fill('Haidilao, SS15');
  await page.getByLabel('Total').fill('280.00');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Haidilao, SS15' })).toBeVisible();
  await expect(page.getByText('RM 280.00', { exact: true })).toBeVisible();
});

test('close is held back until everyone is accounted for', async ({ browser }) => {
  const { page, eventUrl, eventId } = await organiser(browser);
  await seedMember(eventId, 'Mei');
  await addBill(page, eventUrl);
  await page.getByLabel('Your meal').fill('60.00');
  await page.getByRole('button', { name: 'Save' }).first().click();
  await expect(page.locator('.your-status')).toHaveText('Approved');
  await expect(page.getByRole('button', { name: 'Close bill' })).toBeDisabled();
  await expect(page.getByText('1 person still needs approving or marking as not on this bill.')).toBeVisible();
});

test('outsiders get 404 for a bill and its photo', async ({ browser, page }) => {
  const { page: aina, eventUrl } = await organiser(browser);
  await aina.getByRole('link', { name: 'Add a bill' }).click();
  await aina.getByLabel('Receipt photo').setInputFiles('tests/fixtures/receipt.jpg');
  await expect(aina.getByLabel('Total')).toHaveValue('275.50');
  await aina.getByRole('button', { name: 'Save bill' }).click();
  // The reader filled in the shop's name, which becomes the bill's heading.
  await expect(aina.getByRole('heading', { level: 1, name: 'Test Restaurant' })).toBeVisible();
  const billUrl = aina.url();
  expect((await aina.request.get(billUrl + '/photo')).status()).toBe(200);

  await signIn(page, uniqueEmail('outsider'), 'Sam');
  expect((await page.goto(billUrl))?.status()).toBe(404);
  expect((await page.request.get(billUrl + '/photo')).status()).toBe(404);
  expect((await page.goto(billUrl + '/edit'))?.status()).toBe(404);
  expect((await page.goto(eventUrl + '/bills/new'))?.status()).toBe(404);
});

// Quick wins: the meal box adds up. A phone's number keypad has no "+", so a + key beside the box types one and keeps the box focused.
test('a meal typed as a sum, with the + key, is saved as what it comes to', async ({ browser }) => {
  const { page, eventUrl } = await organiser(browser);
  await addBill(page, eventUrl);
  const form = page.locator('.meal-form');
  const box = form.getByLabel('Your meal');
  const plus = form.getByRole('button', { name: '+ Add another amount' });
  await box.fill('18.90');
  await plus.click();
  await expect(box).toHaveValue('18.90 + ');
  await expect(box).toBeFocused();
  await page.keyboard.type('6.50 + 3');
  await expect(form.locator('.sum-line')).toHaveText('= RM 28.40');
  await expectAccessible(page);
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.meal-form').getByLabel('Your meal')).toHaveValue('28.40');
  await expect(page.locator('.meal-form .sum-line')).toHaveText('');

  // Someone not on Kabooom, too.
  await page.getByLabel('Name', { exact: true }).fill('Uncle Lim');
  await page.getByLabel('Their meal').fill('20 + 5.50');
  await expect(page.locator('#guest-meal-sum')).toHaveText('= RM 25.50');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('row', { name: /Uncle Lim/ })).toContainText('25.50');
});

test('without JavaScript, the + key is not shown, and a sum typed with a full keyboard still adds up', async ({ browser }) => {
  const { page, eventUrl } = await organiser(browser);
  const billUrl = await addBill(page, eventUrl);
  const noScripts = await (await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() })).newPage();
  await noScripts.goto(billUrl);
  const form = noScripts.locator('.meal-form');
  await expect(form.locator('[data-add-amount]')).toHaveCount(1);
  await expect(form.locator('[data-add-amount]')).toBeHidden();
  await form.getByLabel('Your meal').fill('18.90 + 6.50');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(noScripts.locator('.meal-form').getByLabel('Your meal')).toHaveValue('25.40');
});
