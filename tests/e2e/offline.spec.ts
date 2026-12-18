import { test, expect, type Page } from '@playwright/test';
import { expectAccessible, signIn, uniqueEmail } from './helpers';

// Review #16: offline, tapping a link showed the browser's own error page, and nothing said Kabooom could be put on a phone.
// The service worker is blocked for every other test (playwright.config.ts); these let it in.
test.use({ serviceWorkers: 'allow' });

/** Waits until the service worker is running and in charge of the page. */
async function workerInCharge(page: Page): Promise<void> {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

test('the site can be installed: its manifest, icons and touch icon open without signing in', async ({ page, request }) => {
  await page.goto('/');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/apple-touch-icon.png');
  // `request` carries no sign-in: what a browser deciding whether to offer Install sees.
  const manifest = await request.get('/manifest.webmanifest');
  expect(manifest.ok()).toBe(true);
  const body = await manifest.json();
  expect(body).toMatchObject({ name: 'Kabooom', start_url: '/', display: 'standalone' });
  for (const icon of body.icons) {
    const response = await request.get(icon.src);
    expect(response.ok(), icon.src).toBe(true);
    expect(response.headers()['content-type'], icon.src).toBe('image/png');
  }
  expect((await request.get('/apple-touch-icon.png')).ok()).toBe(true);
  expect((await request.get('/sw.js')).ok()).toBe(true);
});

test('the offline page is a page of its own that passes the accessibility check', async ({ page }) => {
  await page.goto('/offline.html');
  await expect(page.getByRole('heading', { level: 1, name: "You're offline" })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expectAccessible(page);
});

test('with no connection a page that cannot load shows the offline page, and Try again works once back online', async ({ page, context }) => {
  await page.goto('/signin');
  await workerInCharge(page);

  await context.setOffline(true);
  await page.goto('/events', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1, name: "You're offline" })).toBeVisible();
  await expect(page).toHaveTitle("You're offline · Kabooom");
  // It is the page the tap was for: Try again asks for that same address.
  expect(new URL(page.url()).pathname).toBe('/events');

  await context.setOffline(false);
  await page.getByRole('button', { name: 'Try again' }).click();
  // Signed out, Events leads to sign-in: a real page, from the network.
  await expect(page).toHaveURL(/\/signin\?next=%2Fevents/);
  await expect(page.getByRole('heading', { level: 1, name: "You're offline" })).toHaveCount(0);
});

test('the worker keeps no page for later, so a signed-in page is never shown from a copy', async ({ page, context }) => {
  const email = uniqueEmail('offline');
  await signIn(page, email, 'Aina');
  await workerInCharge(page);
  for (const path of ['/events', '/notifications', '/account']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  }

  // Only the offline page is kept, whatever has been opened.
  const kept = await page.evaluate(async () => {
    const result: Record<string, string[]> = {};
    for (const name of await caches.keys()) result[name] = (await (await caches.open(name)).keys()).map(entry => new URL(entry.url).pathname);
    return result;
  });
  expect(kept).toEqual({ 'kabooom-offline-3': ['/offline.html'] });

  // Offline, a page opened a moment ago is not served again: the offline page comes, with nothing of the account in it.
  await context.setOffline(true);
  await page.goto('/account', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1, name: "You're offline" })).toBeVisible();
  await expect(page.locator('body')).not.toContainText(email);
  await expect(page.locator('body')).not.toContainText('Aina');
  await context.setOffline(false);
});

// The review's own repro was a tap on a link. Inside the app a tap goes through the page-swapping router, which fetches the next
// page itself: a request the worker leaves alone. It falls back to opening the page in the ordinary way when that fails, and that
// is the request the worker answers. Pressed here, so a change to the router that broke the fallback would show.
test('tapping a link inside the app with no connection shows the offline page, not the browser\'s error page', async ({ page, context }) => {
  await signIn(page, uniqueEmail('tap'), 'Aina');
  await workerInCharge(page);
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav).toBeVisible();

  await context.setOffline(true);
  await nav.getByRole('link', { name: 'Events' }).click();
  await expect(page.getByRole('heading', { level: 1, name: "You're offline" })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/events');

  await context.setOffline(false);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Events' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: "You're offline" })).toHaveCount(0);
});
