import { test, expect } from '@playwright/test';
import { expectAccessible, joinedFriend, newEventAsOrganiser, signIn, uniqueEmail } from './helpers';

/** "Download my data": everything Kabooom keeps about a person, in one file that is only ever theirs. */

test('the Account page offers the file, and it holds what the person has done, and nobody else\'s', async ({ browser }) => {
  const aina = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(aina, 'Aina');
  const fariq = await joinedFriend(browser, aina, eventUrl, 'Fariq');

  await fariq.goto('/account');
  const section = fariq.getByRole('region', { name: 'Your data' });
  await expect(section).toContainText('Everything Kabooom keeps about you in one file');
  await expectAccessible(fariq);
  const link = section.getByRole('link', { name: 'Download my data' });
  const href = (await link.getAttribute('href')) ?? '';
  expect(href).toBe('/account/export.json');
  // The browser is asked to save it, not to show it, and nothing about it may be kept by anyone along the way.
  const response = await fariq.request.get(href);
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toBe('application/json; charset=utf-8');
  expect(response.headers()['content-disposition']).toBe('attachment; filename="kabooom-my-data.json"');
  expect(response.headers()['cache-control']).toBe('private, no-store');
  const data = await response.json();
  expect(data.account.name).toBe('Fariq');
  expect(data.events).toEqual([expect.objectContaining({ title: 'Steamboat Night', role: 'guest', answer: 'going' })]);
  expect(data.notifications.length).toBeGreaterThan(0);
  // Aina's address is Aina's: it is in her file, and not in his.
  const ainaData = await (await aina.request.get('/account/export.json')).json();
  expect(ainaData.events[0]).toMatchObject({ role: 'organiser' });
  expect(JSON.stringify(data)).not.toContain(ainaData.account.email);
  // A page that is not signed in has nothing to give.
  const stranger = await (await browser.newContext()).newPage();
  expect((await stranger.request.get('/account/export.json', { maxRedirects: 0 })).status()).not.toBe(200);
});

test('someone who has just signed up still gets a file, with nothing in it yet', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, uniqueEmail('new'), 'Wei');
  const data = await (await page.request.get('/account/export.json')).json();
  expect(data).toMatchObject({ account: { name: 'Wei' }, events: [], bills: [], emailsSentToYou: expect.any(Array) });
});
