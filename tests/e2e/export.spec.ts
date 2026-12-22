import { test, expect, type Page } from '@playwright/test';
import { BASE_URL } from './e2e-env.mjs';
import { joinedFriend, newEventAsOrganiser, signIn, uniqueEmail } from './helpers';

/** Keeping a copy of an event's bills: a summary to send, a spreadsheet, and a page that prints without the buttons. */

/** Adds an equally split bill on the event the page is on, and closes it: everyone going owes the payer their share. */
async function closedEqualBill(page: Page, eventUrl: string, title: string, total: string): Promise<void> {
  await page.goto(eventUrl);
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await page.getByLabel('What it was').fill(title);
  await page.getByLabel('Total').fill(total);
  await page.getByLabel('Equally').check();
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await page.getByRole('button', { name: 'Close bill' }).click();
  await expect(page.getByRole('button', { name: 'Reopen bill' })).toBeVisible();
}

test('the Bills page offers a summary to send, a spreadsheet and a print', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');
  await closedEqualBill(aina, eventUrl, 'Haidilao SS15', '30.00');
  await closedEqualBill(aina, eventUrl, 'Boba run, "large"', '10.00');

  await aina.goto(`${eventUrl}/bills`);
  const section = aina.getByRole('region', { name: 'Share or keep a copy' });
  await expect(section).toBeVisible();
  // The summary is in words, with names for everyone, and it is what the buttons send.
  const summary = section.getByLabel('Summary of the bills');
  await expect(summary).toHaveValue(/^Steamboat Night: the bills\nRM 40\.00 spent across 2 bills\.\n/);
  await expect(summary).toHaveValue(/Fariq owes Aina RM 20\.00\n/);
  await expect(summary).toHaveValue(new RegExp(`See it in Kabooom: ${BASE_URL}${new URL(eventUrl).pathname}/bills$`));
  const whatsapp = section.getByRole('link', { name: 'Send on WhatsApp' });
  expect(decodeURIComponent((await whatsapp.getAttribute('href')) ?? '')).toContain('Fariq owes Aina RM 20.00');
  await expect(section.getByRole('button', { name: 'Copy summary' })).toBeVisible();
  await expect(section.getByRole('button', { name: 'Print or save as PDF' })).toBeVisible();

  // The spreadsheet: a row for each person on each bill, for people in the event only.
  const download = section.getByRole('link', { name: /Download as a spreadsheet/ });
  const href = (await download.getAttribute('href')) ?? '';
  const response = await aina.request.get(href);
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toBe('text/csv; charset=utf-8');
  expect(response.headers()['content-disposition']).toBe('attachment; filename="steamboat-night-bills.csv"');
  const csv = await response.text();
  expect(csv.startsWith('﻿Bill,Paid by,Bill total,Total (RM),Bill status,Person,Share (RM),Payment\r\n')).toBe(true);
  expect(csv).toContain('Haidilao SS15,Aina,RM 30.00,30.00,Closed,Fariq,15.00,Owes\r\n');
  expect(csv).toContain('"Boba run, ""large""",Aina,RM 10.00,10.00,Closed,Fariq,5.00,Owes\r\n');
  expect(csv).toContain('Haidilao SS15,Aina,RM 30.00,30.00,Closed,Aina,15.00,Paid the bill\r\n');
  // A member sees it too; a signed-in stranger does not learn the event exists.
  expect((await fariq.request.get(href)).status()).toBe(200);
  const stranger = await (await browser.newContext()).newPage();
  await signIn(stranger, uniqueEmail('stranger'), 'Sam');
  expect((await stranger.request.get(href)).status()).toBe(404);
});

/** Runs in the page: whatever is on it whose writing is under 4.5:1 on white. */
function faintOnPaper(): string[] {
  const light = (value: number) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  const contrastOnWhite = (color: string) => {
    const [r, g, b] = color.match(/[\d.]+/g)!.map(channel => light(Number(channel) / 255));
    return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
  };
  return [...document.querySelectorAll<HTMLElement>('body *')]
    .filter(element => element.checkVisibility() && [...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== ''))
    .map(element => ({ words: element.textContent!.trim().slice(0, 40), contrast: contrastOnWhite(getComputedStyle(element).color) }))
    .filter(({ contrast }) => contrast < 4.5)
    .map(({ words, contrast }) => `${contrast.toFixed(1)}:1 ${words}`);
}

test('a page prints without the nav and the buttons, and with what is on it', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  await joinedFriend(browser, aina, eventUrl, 'Fariq');
  await closedEqualBill(aina, eventUrl, 'Haidilao SS15', '30.00');
  await aina.goto(`${eventUrl}/bills`);
  await expect(aina.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await expect(aina.getByRole('link', { name: 'Add a bill' })).toBeVisible();

  await aina.emulateMedia({ media: 'print' });
  await expect(aina.getByRole('navigation', { name: 'Main' })).toBeHidden();
  await expect(aina.getByRole('link', { name: 'Add a bill' })).toBeHidden();
  await expect(aina.getByRole('region', { name: 'Share or keep a copy' })).toBeHidden();
  await expect(aina.getByRole('heading', { level: 1, name: 'Bills' })).toBeVisible();
  await expect(aina.getByRole('region', { name: 'Who still owes' })).toContainText('Fariq owes you RM 15.00');
  await expect(aina.getByRole('region', { name: 'All bills' })).toContainText('Haidilao SS15');
  // On paper it is black on white, whatever the screen's appearance.
  expect(await aina.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(255, 255, 255)');
  // The dark theme's writing is cream, which can't be read on white paper: every word is dark enough whichever theme the page is in.
  for (const theme of ['light', 'dark']) {
    await aina.evaluate(chosen => { document.documentElement.dataset.theme = chosen; }, theme);
    expect(await aina.evaluate(faintOnPaper), `in the ${theme} theme`).toEqual([]);
  }
  await aina.emulateMedia({ media: 'screen' });
  await expect(aina.getByRole('navigation', { name: 'Main' })).toBeVisible();
});

test.describe('without JavaScript', () => {
  test('the summary can still be read and sent, and the spreadsheet downloaded', async ({ browser }) => {
    const aina = await (await browser.newContext()).newPage();
    const eventUrl = await newEventAsOrganiser(aina, 'Aina');
    await joinedFriend(browser, aina, eventUrl, 'Fariq');
    await closedEqualBill(aina, eventUrl, 'Haidilao SS15', '30.00');
    const plain = await (await browser.newContext({ javaScriptEnabled: false, storageState: await aina.context().storageState() })).newPage();
    await plain.goto(`${eventUrl}/bills`);
    const section = plain.getByRole('region', { name: 'Share or keep a copy' });
    await expect(section.getByLabel('Summary of the bills')).toHaveValue(/Fariq owes Aina RM 15\.00/);
    await expect(section.getByRole('link', { name: 'Send on WhatsApp' })).toBeVisible();
    await expect(section.getByRole('link', { name: /Download as a spreadsheet/ })).toBeVisible();
    // Buttons that need a script are not offered.
    await expect(section.getByRole('button', { name: 'Copy summary' })).toBeHidden();
    await expect(section.getByRole('button', { name: 'Print or save as PDF' })).toBeHidden();
  });
});
