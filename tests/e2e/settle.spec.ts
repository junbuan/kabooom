import { test, expect } from '@playwright/test';
import { expectAccessible, joinedFriend, newEventAsOrganiser, seedMember, signIn, uniqueEmail } from './helpers';

test('the design example, from receipt to paid', async ({ browser }) => {
  // Aina organises and pays; Fariq joins by link; Jun Hao and Mei are seeded members; Uncle Lim isn't on Kaboom.
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  await aina.goto('/account/edit');
  await aina.getByLabel('How to pay me').fill('DuitNow 012-345 6789');
  await aina.getByRole('button', { name: 'Save' }).click();
  // Saving posts in the background; let it land before the next step navigates away.
  await expect(aina.getByText('Saved.')).toBeVisible();
  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
  const eventId = new URL(eventUrl).pathname.split('/')[2];
  await seedMember(eventId, 'Jun Hao');
  await seedMember(eventId, 'Mei');

  await aina.goto(eventUrl);
  await aina.getByRole('link', { name: 'Add a bill' }).click();
  await aina.getByLabel('What it was').fill('Haidilao SS15');
  await aina.getByLabel('Total').fill('275.50');
  await aina.getByRole('button', { name: 'Save bill' }).click();
  await expect(aina.getByRole('heading', { level: 1, name: 'Haidilao SS15' })).toBeVisible();
  const billUrl = aina.url();
  await aina.getByLabel('Your meal').fill('60.00');
  await aina.getByRole('button', { name: 'Save' }).first().click();
  await fariq.goto(billUrl);
  await fariq.getByLabel('Your meal').fill('50.00');
  await fariq.getByRole('button', { name: 'Save' }).first().click();
  await expect(fariq.locator('.your-status')).toHaveText('Waiting for approval');
  await aina.reload();
  await aina.getByRole('row', { name: /Fariq/ }).getByRole('button', { name: 'Approve' }).click();
  // Each button posts and the page is swapped in afresh; typing before it lands would be wiped.
  await expect(aina.getByRole('row', { name: /Fariq/ })).toContainText('Approved');
  for (const [name, meal] of [['Jun Hao', '50.00'], ['Mei', '40.00']]) {
    const row = aina.getByRole('row', { name: new RegExp(name) });
    await row.getByLabel('Meal').fill(meal);
    await row.getByRole('button', { name: 'Enter for them' }).click();
    await expect(aina.getByRole('row', { name: new RegExp(name) })).toContainText('Approved');
  }
  await aina.getByLabel('Name').fill('Uncle Lim');
  await aina.getByLabel('Their meal').fill('30.00');
  await aina.getByRole('button', { name: 'Add', exact: true }).click();
  await aina.getByRole('row', { name: /Uncle Lim/ }).getByRole('button', { name: 'Approve' }).click();
  await expect(aina.getByRole('row', { name: /Uncle Lim/ })).toContainText('Approved');
  await expect(aina.getByText('Left in the pool RM 45.50')).toBeVisible();
  await aina.getByRole('button', { name: 'Close bill' }).click();

  for (const share of ['Aina RM 71.87', 'Fariq RM 59.89', 'Jun Hao RM 59.89', 'Mei RM 47.91', 'Uncle Lim RM 35.94'])
    await expect(aina.getByText(share)).toBeVisible();

  await fariq.goto(billUrl);
  await expect(fariq.getByText('Your share RM 59.89')).toBeVisible();
  await expect(fariq.getByText('(meal RM 50.00 + RM 9.89 of the rest)')).toBeVisible();
  await expect(fariq.getByText('How to pay Aina: DuitNow 012-345 6789')).toBeVisible();
  await fariq.getByRole('button', { name: "I've paid" }).click();
  await expect(fariq.getByText('Waiting for Aina to confirm')).toBeVisible();
  await aina.reload();
  await expect(aina.getByText("Fariq says they've paid")).toBeVisible();
  await aina.getByRole('button', { name: 'Got it' }).click();
  await expect(aina.getByText("Fariq says they've paid")).toHaveCount(0);
  await fariq.reload();
  await expect(fariq.getByText('Paid', { exact: true })).toBeVisible();
  await expectAccessible(fariq);
});

test('the payer can reopen a bill before anyone has paid, and mark a payment by hand', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  await seedMember(new URL(eventUrl).pathname.split('/')[2], 'Mei');
  await aina.goto(eventUrl);
  await aina.getByRole('link', { name: 'Add a bill' }).click();
  await aina.getByLabel('What it was').fill('Boba run');
  await aina.getByLabel('Total').fill('20.00');
  await aina.getByLabel('Equally').check();
  await aina.getByRole('button', { name: 'Save bill' }).click();
  await aina.getByRole('button', { name: 'Close bill' }).click();
  await expect(aina.getByText('Mei RM 10.00')).toBeVisible();
  await aina.getByRole('button', { name: 'Reopen bill' }).click();
  await expect(aina.getByRole('button', { name: 'Close bill' })).toBeEnabled();
  await aina.getByRole('button', { name: 'Close bill' }).click();
  await aina.getByRole('button', { name: 'Mark paid' }).click();
  await expect(aina.getByRole('button', { name: 'Reopen bill' })).toHaveCount(0);
  await expectAccessible(aina);
  // Marked by mistake: Undo makes it owed again, and the bill can be reopened once more.
  await aina.getByRole('button', { name: /^Undo/ }).click();
  await expect(aina.getByRole('button', { name: 'Mark paid' })).toBeVisible();
  await expect(aina.getByRole('button', { name: 'Reopen bill' })).toBeVisible();
  await aina.getByRole('button', { name: 'Mark paid' }).click();
  await expect(aina.getByRole('button', { name: 'Reopen bill' })).toHaveCount(0);
  await aina.goto(eventUrl);
  await expect(aina.getByText('Closed · Everyone has paid')).toBeVisible();
});

// Review F1: once a friend has paid, the payer couldn't fix a missed person or amount, and wasn't told why.
test('a bill someone has paid on says it is locked, and offers a new bill for the difference', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  await seedMember(new URL(eventUrl).pathname.split('/')[2], 'Mei');
  await aina.goto(eventUrl);
  await aina.getByRole('link', { name: 'Add a bill' }).click();
  await aina.getByLabel('What it was').fill('Boba run');
  await aina.getByLabel('Total').fill('20.00');
  await aina.getByLabel('Equally').check();
  await aina.getByRole('button', { name: 'Save bill' }).click();
  await aina.getByRole('button', { name: 'Close bill' }).click();
  // Nobody has paid yet: the bill can still be reopened, so nothing says it is locked.
  await expect(aina.getByRole('button', { name: 'Reopen bill' })).toBeVisible();
  await expect(aina.getByText(/so this bill is locked/)).toHaveCount(0);

  await aina.getByRole('button', { name: 'Mark paid' }).click();
  await expect(aina.getByText("Mei has already paid, so this bill is locked and its shares can't change.")).toBeVisible();
  await expectAccessible(aina);
  await aina.getByRole('link', { name: 'Add a bill for the difference' }).click();
  await expect(aina.getByRole('heading', { level: 1, name: 'Add a bill' })).toBeVisible();
  await expect(aina.getByLabel('What it was')).toHaveValue('Boba run (extra)');
  await expect(aina.getByText('This adds to Boba run, which is locked.')).toBeVisible();
  await aina.getByLabel('Total').fill('5.00');
  await aina.getByRole('button', { name: 'Save bill' }).click();
  await expect(aina.getByRole('heading', { level: 1, name: 'Boba run (extra)' })).toBeVisible();

  // Something that isn't a bill of this event is ignored, not an error.
  await aina.goto(`${eventUrl}/bills/new?extra=not-a-bill`);
  await expect(aina.getByLabel('What it was')).toHaveValue('');
  await expect(aina.getByText(/which is locked/)).toHaveCount(0);
});

test('a replaced payment QR code shows at once', async ({ page }) => {
  await signIn(page, uniqueEmail('qr'), 'Aina');
  await page.goto('/account/edit');
  await page.getByLabel('Payment QR code (optional)').setInputFiles('tests/fixtures/receipt.jpg');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  const before = await page.getByRole('img', { name: 'Your payment QR code' }).getAttribute('src');
  await page.getByRole('link', { name: 'Edit profile' }).click();
  await page.getByLabel('Payment QR code (optional)').setInputFiles('tests/fixtures/qr.png');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Your payment QR code' })).not.toHaveAttribute('src', before!);
  // The picture on screen is the new one (8 × 8), not the receipt the page showed before.
  await expect.poll(() => page.getByRole('img', { name: 'Your payment QR code' }).evaluate(img => (img as HTMLImageElement).naturalWidth)).toBe(8);
});

test('a refused save keeps the Remove QR code tick, so saving again removes it', async ({ page }) => {
  await signIn(page, uniqueEmail('qr-remove'), 'Aina');
  await page.goto('/account/edit');
  await page.getByLabel('Payment QR code (optional)').setInputFiles('tests/fixtures/qr.png');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await page.getByRole('link', { name: 'Edit profile' }).click();
  await page.getByLabel('Remove QR code').check();
  await page.getByLabel('Display name').fill('   ');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Enter a name.')).toBeVisible();
  await expect(page.getByLabel('Remove QR code')).toBeChecked();
  await page.getByLabel('Display name').fill('Aina');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Your payment QR code' })).toHaveCount(0);
});

test('a payment QR code is shown to people who owe, and can be removed', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  await aina.goto('/account/edit');
  await aina.getByLabel('Payment QR code (optional)').setInputFiles('tests/fixtures/receipt.jpg');
  await aina.getByRole('button', { name: 'Save' }).click();
  await expect(aina.getByText('Saved.')).toBeVisible();
  await expect(aina.getByRole('img', { name: 'Your payment QR code' })).toBeVisible();
  await expectAccessible(aina);

  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
  await aina.goto(eventUrl);
  await aina.getByRole('link', { name: 'Add a bill' }).click();
  await aina.getByLabel('What it was').fill('Boba run');
  await aina.getByLabel('Total').fill('20.00');
  await aina.getByLabel('Equally').check();
  await aina.getByRole('button', { name: 'Save bill' }).click();
  await aina.getByRole('button', { name: 'Close bill' }).click();
  await expect(aina.getByText('Fariq RM 10.00')).toBeVisible();
  const billUrl = aina.url();

  await fariq.goto(billUrl);
  await expect(fariq.getByRole('img', { name: "Aina's payment QR code" })).toBeVisible();
  const qr = await fariq.request.get(billUrl + '/pay-qr');
  expect(qr.headers()['content-type']).toBe('image/jpeg');
  expect(qr.headers()['x-content-type-options']).toBe('nosniff');
  await expectAccessible(fariq);

  // Removing it takes it off the bill too.
  await aina.goto('/account/edit');
  await aina.getByLabel('Remove QR code').check();
  await aina.getByRole('button', { name: 'Save' }).click();
  await expect(aina.getByText('Saved.')).toBeVisible();
  await expect(aina.getByRole('img', { name: 'Your payment QR code' })).toHaveCount(0);
  await fariq.reload();
  await expect(fariq.getByRole('img', { name: "Aina's payment QR code" })).toHaveCount(0);
  expect((await fariq.request.get(billUrl + '/pay-qr')).status()).toBe(404);
});
