import { test, expect, type Browser, type Page } from '@playwright/test';
import { EVENT_DATE, daysAhead, expectAccessible, joinedFriend, seedMember, seedPastEvents, signIn, uniqueEmail, writtenWhen } from './helpers';

/**
 * Every page the review added or changed, at the five widths where layouts have broken (320 and 390 for phones; 1149 and 1150,
 * either side of the nav pill's move from the bottom of the screen to the top; 1920 for a big screen): nothing scrolls sideways,
 * and the accessibility scan finds nothing. It is the longest test there is, so each colour scheme has a file of its own
 * (responsive.spec.ts and dark-responsive.spec.ts), for parts of the suite running side by side to share out.
 */

const WIDTHS = [320, 390, 1149, 1150, 1920];
/**
 * The system font on Linux, and so on CI, is DejaVu Sans: one of the widest in common use, and wider than the fonts on a phone.
 * The sweep asks for it by name, so it looks the same on every machine and a layout that only fits a narrow font fails here
 * too, not only after a push.
 */
const WIDE_FONT = ':root { --font: "DejaVu Sans", sans-serif; }';
// A 1×1 picture for a transfer slip.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** Asks for the wide font on every page `page` opens from now on. */
export async function useWideFont(page: Page): Promise<void> {
  await page.addInitScript(css => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = css;
      document.head.append(style);
    });
  }, WIDE_FONT);
}

/** Fails the test, at its end, if the page can be scrolled sideways, and says what holds it wider than the screen. */
export async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  // When it does, name what reaches past the edge, so the fix starts from the culprit.
  const past = sideways > 0 ? await page.evaluate(() => {
    const edge = document.documentElement.clientWidth;
    const depth = (el: Element) => { let d = 0; for (let n = el.parentElement; n; n = n.parentElement) d += 1; return d; };
    // The deepest first: the container that is too wide only follows the thing inside it that is.
    return [...document.querySelectorAll('body *')]
      .filter(el => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().right > edge + 1)
      .sort((a, b) => depth(b) - depth(a))
      .slice(0, 8).map(el => `${el.tagName.toLowerCase()}.${String(el.className).split(' ').join('.')} (${Math.round(el.getBoundingClientRect().right)} px: ${(el.textContent ?? '').trim().slice(0, 40)})`);
  }) : [];
  const wide = sideways > 0 ? await page.evaluate(() => {
    // What could not be squeezed under the room the page has, however narrow it is made.
    const main = document.querySelector('main')!;
    const room = main.clientWidth - parseFloat(getComputedStyle(main).paddingLeft) - parseFloat(getComputedStyle(main).paddingRight);
    return [...document.querySelectorAll('main *')].map(el => {
      const style = (el as HTMLElement).style.cssText;
      (el as HTMLElement).style.width = 'min-content'; (el as HTMLElement).style.maxWidth = 'none';
      const w = Math.round(el.getBoundingClientRect().width);
      (el as HTMLElement).style.cssText = style;
      return { w, label: `${el.tagName.toLowerCase()}.${String(el.className).split(' ').join('.')}` };
    }).filter(entry => entry.w > room).slice(0, 6).map(entry => `${entry.w}px ${entry.label}`);
  }) : [];
  // Soft, so one run lists every page that scrolls sideways rather than stopping at the first.
  expect.soft(sideways, `the page scrolls sideways; past the edge: ${past.join(', ')}; needing more than the room: ${wide.join(', ')}`).toBeLessThanOrEqual(0);
}

async function organise(page: Page, title: string, extra: { plan?: string } = {}): Promise<string> {
  await page.goto('/events/new');
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Start date').fill(EVENT_DATE);
  await page.getByLabel('Start time').fill('19:00');
  await page.getByLabel('Place').fill('Haidilao SS15');
  if (extra.plan) await page.getByLabel('Plan').fill(extra.plan);
  await page.getByRole('button', { name: 'Create event' }).click();
  await page.waitForURL(/\/events\/[A-Za-z0-9]{12}$/);
  return page.url();
}

/** Adds an equally split bill on the event and closes it. Returns the bill's address. */
async function closedBill(page: Page, eventUrl: string, title: string, total: string): Promise<string> {
  await page.goto(eventUrl);
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await page.getByLabel('What it was').fill(title);
  await page.getByLabel('Total').fill(total);
  await page.getByLabel('Equally').check();
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  const billUrl = page.url();
  await page.getByRole('button', { name: 'Close bill' }).click();
  await expect(page.getByRole('button', { name: 'Reopen bill' })).toBeVisible();
  return billUrl;
}

/** Adds a by-meal bill and splits it by item. Returns the bill's address. */
async function itemisedBill(page: Page, eventUrl: string, title: string, total: string): Promise<string> {
  await page.goto(eventUrl);
  await page.getByRole('link', { name: 'Add a bill' }).click();
  await page.getByLabel('What it was').fill(title);
  await page.getByLabel('Total').fill(total);
  // A new bill starts as the event's last one was split (equally, here), so by meal is asked for.
  await page.getByLabel('By what each person ate').check();
  await page.getByRole('button', { name: 'Save bill' }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  const billUrl = page.url();
  await page.getByText('Split by item', { exact: true }).click();
  await page.getByLabel('Items, one to a line').fill('Roti canai with a very long name that goes on and on 8.00\nTeh tarik 4.50\nNasi lemak special 12.00\nSatay 25.00');
  await page.getByRole('button', { name: 'Add items' }).click();
  await expect(page.getByText('4 items, RM 49.50.')).toBeVisible();
  return billUrl;
}

interface Scene {
  host: Page;
  fariq: Page;
  visitor: Page;
  /** Each page to look at: who looks, what to call it, where, and anything to do on arrival. */
  views: { who: 'host' | 'fariq' | 'visitor'; label: string; path: string; prepare?: (page: Page) => Promise<void> }[];
}

/**
 * A busy corner of Kabooom: an event of fifteen people with an invitation still out, a closed bill with a payment waiting on its
 * slip and another still owed, two people who owe each other across events, a long History, a cancelled event and a date vote.
 */
async function scene(browser: Browser): Promise<Scene> {
  const hostEmail = uniqueEmail('sweep');
  const host = await (await browser.newContext()).newPage();
  await signIn(host, hostEmail, 'Aina');
  const steamboat = await organise(host, 'Steamboat Night', { plan: 'Meet at 6:30 at the entrance.\nBring snacks: https://example.com/menu' });
  const steamboatId = new URL(steamboat).pathname.split('/')[2];
  for (let n = 1; n <= 13; n++) await seedMember(steamboatId, `Member ${String(n).padStart(2, '0')}`);
  const fariq = await joinedFriend(browser, host, steamboat, 'Fariq');
  // One invitation still out, with the organiser's chase tools.
  await host.goto(steamboat);
  await host.getByLabel('Email addresses').fill(uniqueEmail('waiting'));
  await host.getByRole('button', { name: 'Send invitations' }).click();
  await expect(host.getByRole('status').filter({ hasText: '1 invited' })).toBeVisible();

  const paid = await closedBill(host, steamboat, 'Haidilao SS15', '90.00');
  const owed = await closedBill(host, steamboat, 'Boba run', '45.00');
  // Fariq says he has paid the first, with a slip.
  await fariq.goto(paid);
  await fariq.getByText('Add a transfer slip', { exact: true }).click();
  await fariq.getByLabel('Photo of the transfer').setInputFiles({ name: 'slip.png', mimeType: 'image/png', buffer: PNG });
  await fariq.getByRole('button', { name: "I've paid" }).click();
  await expect(fariq.getByText(/Waiting for .* to confirm/)).toBeVisible();

  // A bill split by item: Fariq has ticked some of it, and a guest is waiting to be given items.
  const itemised = await itemisedBill(host, steamboat, 'Mamak supper', '60.00');
  await fariq.goto(itemised);
  await fariq.locator('.claim-form').getByRole('checkbox', { name: /^Teh tarik/ }).check();
  await fariq.locator('.claim-form').getByRole('checkbox', { name: /^Satay/ }).check();
  await fariq.locator('.claim-form').getByRole('button', { name: 'Save' }).click();
  await expect(fariq.getByText(/^Your meal RM 29\.50/)).toBeVisible();
  await host.goto(itemised);
  await host.getByLabel('Name', { exact: true }).fill('Uncle Lim');
  await host.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(host.getByRole('row', { name: /Uncle Lim/ })).toBeVisible();

  // Fariq runs an event of his own that Aina joins, and pays for it: now they owe each other.
  const karaoke = await organise(fariq, 'Karaoke');
  await fariq.goto(karaoke);
  const link = await fariq.locator('[data-link-input]').inputValue();
  await host.goto(link);
  await host.getByRole('button', { name: 'Going' }).click();
  await expect(host.getByRole('heading', { level: 3, name: /^Going \(/ })).toBeVisible();
  await closedBill(fariq, karaoke, 'Karaoke room', '60.00');

  // A long History, a cancelled event, and a date being voted on.
  await seedPastEvents(hostEmail, 35);
  const cancelled = await organise(host, 'Cancelled trip');
  await host.getByText('Cancel event', { exact: true }).click();
  await host.getByRole('button', { name: 'Cancel for everyone' }).click();
  await expect(host.getByText(/Event cancelled/)).toBeVisible();
  const voting = await organise(host, 'Date to decide');
  await host.getByText('Vote on the date', { exact: true }).click();
  for (const day of [daysAhead(70), daysAhead(77)]) {
    await host.getByLabel('Start date').fill(day);
    await host.getByRole('button', { name: 'Add a date' }).click();
    // The page swaps in after the click returns: wait for the date to be listed before adding the next.
    await expect(host.getByText(writtenWhen({ startDate: day }), { exact: true })).toBeVisible();
  }

  const visitor = await (await browser.newContext()).newPage();
  const path = (url: string) => new URL(url).pathname;
  return {
    host, fariq, visitor,
    views: [
      { who: 'host', label: 'Home', path: '/' },
      { who: 'host', label: 'Events', path: '/events' },
      { who: 'host', label: 'an event of fifteen', path: path(steamboat) },
      { who: 'host', label: 'Edit event', path: `${path(steamboat)}/edit` },
      { who: 'host', label: 'the Bills page', path: `${path(steamboat)}/bills` },
      { who: 'host', label: 'a bill with a payment waiting', path: path(paid) },
      { who: 'host', label: 'a bill, as its payer', path: path(owed) },
      { who: 'host', label: 'a bill split by item, as its payer', path: path(itemised) },
      { who: 'host', label: 'a bill split by item, with the edit and tick-for-them folds open', path: path(itemised),
        prepare: async page => {
          await page.getByText('Edit items', { exact: true }).click();
          await page.locator('summary', { hasText: 'Tick for them' }).first().click();
        } },
      { who: 'host', label: 'a cancelled event', path: path(cancelled) },
      { who: 'host', label: 'a date vote', path: path(voting) },
      { who: 'host', label: 'History', path: '/events/history' },
      { who: 'host', label: 'History, older', path: '/events/history?shown=60' },
      { who: 'host', label: 'Notifications', path: '/notifications' },
      { who: 'host', label: 'Account, with deleting blocked', path: '/account' },
      { who: 'host', label: 'Edit profile', path: '/account/edit' },
      { who: 'fariq', label: 'a bill still owed, with the slip form open', path: path(owed), prepare: page => page.getByText('Add a transfer slip', { exact: true }).click() },
      { who: 'fariq', label: 'a bill paid with a slip', path: path(paid) },
      { who: 'fariq', label: 'a bill split by item, ticking what he had', path: path(itemised) },
      { who: 'fariq', label: 'Home, with what is netted off', path: '/' },
      { who: 'visitor', label: 'the landing page', path: '/' },
      { who: 'visitor', label: 'sign-in', path: '/signin' },
      { who: 'visitor', label: 'the offline page', path: '/offline.html' },
    ],
  };
}

export async function sweepEveryPage(browser: Browser, scheme: 'light' | 'dark'): Promise<void> {
  test.setTimeout(900_000);
  const { host, fariq, visitor, views } = await scene(browser);
  const people = { host, fariq, visitor };
  for (const page of Object.values(people)) await useWideFont(page);
  let looked = 0;
  for (const width of WIDTHS) {
    for (const page of Object.values(people)) {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme: scheme });
    }
    for (const view of views) {
      await test.step(`${view.label}, ${width} px, ${scheme}`, async () => {
        const page = people[view.who];
        await page.goto(view.path);
        await view.prepare?.(page);
        await expectNoSidewaysScroll(page);
        await expectAccessible(page);
        looked += 1;
      });
    }
  }
  // Every page at every width was looked at: nothing was skipped quietly.
  expect(looked).toBe(views.length * WIDTHS.length);
}
