import { test, expect, type Locator, type Page } from '@playwright/test';
import { expectAccessible, joinedFriend, newEventAsOrganiser } from './helpers';

/**
 * Colour that means something (the "ink on paper" design): red where something ends, green where it is done. Colours are read back
 * as computed values and compared with the tokens, so the same checks hold in light and in dark (`npm run test:e2e:dark`), and a
 * rule that loses a fight with `.btn.secondary` or `.confirm[open] summary` fails here, not just in a screenshot.
 */

/** What a CSS colour (a token, or a mix of tokens) computes to on this page, to compare with an element's computed style. */
async function paint(page: Page, cssValue: string): Promise<string> {
  return page.evaluate(value => {
    const probe = document.createElement('span');
    probe.style.color = value;
    document.body.append(probe);
    const painted = getComputedStyle(probe).color;
    probe.remove();
    return painted;
  }, cssValue);
}

/** The wash a quiet red toggle takes when it is under a pointer or open: the red wash mixed 5% towards the red ink. */
const DEEPER_WASH = 'color-mix(in srgb, var(--danger) 5%, var(--danger-tint))';

const writing = (el: Locator) => el.evaluate(node => getComputedStyle(node).color);
const wash = (el: Locator) => el.evaluate(node => getComputedStyle(node).backgroundColor);
const widthOf = (el: Locator, side: 'borderTopWidth' | 'paddingTop') => el.evaluate((node, property) => getComputedStyle(node)[property], side);
/** A colour can still be on its way to its new value (buttons ease their background), so it is waited for, not read once. */
const eventuallyWash = (el: Locator, expected: string) => expect.poll(() => wash(el)).toBe(expected);

/** A pointer can only hover where the device has one: the phone profile has none, so hover is not asserted there. */
const hasHover = (page: Page) => page.evaluate(() => matchMedia('(hover: hover)').matches);

test('Leave event is quiet red at rest, deeper under a pointer and when open, and nothing draws a line above it', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const friend = await joinedFriend(browser, host, eventUrl, 'Fariq');
  const [danger, tint, deeper] = [await paint(friend, 'var(--danger)'), await paint(friend, 'var(--danger-tint)'), await paint(friend, DEEPER_WASH)];
  const toggle = friend.locator('.event-leave > details > summary');
  await expect(toggle).toHaveText('Leave event');
  await expect(toggle.locator('svg[data-icon="log-out"]')).toHaveCount(1);

  // At rest.
  await friend.mouse.move(0, 0);
  expect(await writing(toggle)).toBe(danger);
  await eventuallyWash(toggle, tint);
  // The line above it is gone: what sets it apart is the page's ordinary gap.
  expect(await widthOf(friend.locator('.event-leave'), 'borderTopWidth')).toBe('0px');
  expect(await widthOf(friend.locator('.event-leave'), 'paddingTop')).toBe('0px');

  // Under a pointer.
  if (await hasHover(friend)) {
    await toggle.hover();
    await eventuallyWash(toggle, deeper);
    expect(await writing(toggle)).toBe(danger);
  }

  // Open, with the pointer gone: still the deeper wash, not the tan an open secondary button wears, and its question is on red too.
  await toggle.click();
  await friend.mouse.move(0, 0);
  await eventuallyWash(toggle, deeper);
  expect(await writing(toggle)).toBe(danger);
  await expect(friend.locator('.event-leave > details > .confirm-body')).toBeVisible();
  expect(await wash(friend.locator('.event-leave > details > .confirm-body'))).toBe(tint);
});

test('the second step inside the question stays plain, so it stands out from the red panel around it', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  const friend = await joinedFriend(browser, host, eventUrl, 'Fariq');
  await friend.locator('.event-leave > details > summary').click();
  const next = friend.locator('.event-leave .confirm-again > summary');
  await expect(next).toHaveText('Yes, leave');
  await friend.mouse.move(0, 0);
  expect(await writing(next)).toBe(await paint(friend, 'var(--ink)'));
  expect(await wash(next)).not.toBe(await paint(friend, 'var(--danger-tint)'));
  await next.click();
  await expect(friend.locator('.event-leave .confirm-again > .confirm-body')).toBeVisible();
  expect(await wash(friend.locator('.event-leave .confirm-again > .confirm-body'))).toBe(await paint(friend, 'var(--tile)'));
  // Both questions open, red inside plain inside red: still readable.
  await expectAccessible(friend);
});

test("the organiser's Cancel event and Delete event are quiet red, Hand over organising is not, and the group has no line above it", async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  await joinedFriend(browser, host, eventUrl, 'Fariq');
  await host.goto(eventUrl);
  const [danger, tint, ink, tile] = [await paint(host, 'var(--danger)'), await paint(host, 'var(--danger-tint)'), await paint(host, 'var(--ink)'), await paint(host, 'var(--tile)')];
  await host.mouse.move(0, 0);

  // Each toggle is the first thing inside its <details>; the question it opens is the second.
  const box = (words: string) => host.locator('.event-delete > details').filter({ has: host.locator('summary', { hasText: words }) });
  const toggleOf = (words: string) => box(words).locator(':scope > summary');
  for (const [words, icon] of [['Cancel event', 'x-circle'], ['Delete event', 'trash']] as const) {
    expect(await writing(toggleOf(words))).toBe(danger);
    await eventuallyWash(toggleOf(words), tint);
    await expect(toggleOf(words).locator(`svg[data-icon="${icon}"]`)).toHaveCount(1);
  }
  // Handing over ends nothing, so it stays plain, with its own icon.
  expect(await writing(toggleOf('Hand over organising'))).toBe(ink);
  await eventuallyWash(toggleOf('Hand over organising'), tile);
  await expect(toggleOf('Hand over organising').locator('svg[data-icon="swap"]')).toHaveCount(1);
  expect(await widthOf(host.locator('.event-delete'), 'borderTopWidth')).toBe('0px');

  // Opened, the question is on the red wash and its confirm button is solid red.
  await toggleOf('Delete event').click();
  const body = box('Delete event').locator(':scope > .confirm-body');
  await expect(body).toBeVisible();
  expect(await wash(body)).toBe(tint);
  const confirm = body.getByRole('button', { name: 'Delete for everyone' });
  await expect(confirm).toBeVisible();
  expect(await wash(confirm)).toBe(danger);
  await toggleOf('Cancel event').click();
  await expectAccessible(host);
});

test('Remove beside a member and Reset link are red writing on no wash, closed or open', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  await joinedFriend(browser, host, eventUrl, 'Fariq');
  await host.goto(eventUrl);
  const [danger, tint] = [await paint(host, 'var(--danger)'), await paint(host, 'var(--danger-tint)')];
  for (const [toggle, words] of [[host.locator('.member-remove > summary'), 'Remove'], [host.locator('details.confirm-danger > summary.link-btn', { hasText: 'Reset link' }), 'Reset link']] as const) {
    await host.mouse.move(0, 0);
    await expect(toggle).toHaveText(words);
    expect(await writing(toggle)).toBe(danger);
    expect(await wash(toggle)).toBe('rgba(0, 0, 0, 0)');
    await toggle.click();
    await host.mouse.move(0, 0);
    // Open, it is still only red writing: no tan bar behind it, which is what an open button wears.
    expect(await writing(toggle)).toBe(danger);
    await expect.poll(() => wash(toggle)).toBe('rgba(0, 0, 0, 0)');
    expect(await wash(toggle.locator('xpath=..').locator(':scope > .confirm-body'))).toBe(tint);
  }
  await expectAccessible(host);
});

test('the cancelled notice is green right after cancelling and red once it is a standing banner', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  const eventUrl = await newEventAsOrganiser(host);
  await host.getByText('Cancel event', { exact: true }).click();
  await host.getByRole('button', { name: 'Cancel for everyone' }).click();

  // Just cancelled: a confirmation of what the organiser did.
  const done = host.getByRole('status').filter({ hasText: 'Event cancelled. Everyone in it has been told.' });
  await expect(done).toBeVisible();
  await expect(done.locator('svg[data-icon="check-circle"]')).toHaveCount(1);
  expect(await wash(done)).toBe(await paint(host, 'var(--success-tint)'));
  await expectAccessible(host);

  // Later: the event is simply cancelled, and the banner says so in red.
  await host.goto(eventUrl);
  const standing = host.locator('.notice', { hasText: 'This event was cancelled.' });
  await expect(standing).toBeVisible();
  await expect(standing.locator('svg[data-icon="x-circle"]')).toHaveCount(1);
  expect(await wash(standing)).toBe(await paint(host, 'var(--danger-tint)'));
  await expectAccessible(host);
});

test('the arrow at the end of every kind of row is the chevron in the muted ink, and stays drawn in forced colours', async ({ page }) => {
  // The stylesheets are on every page, so one stands in for all: it is given a row of each kind that ends in an arrow.
  await page.goto('/signin');
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', `<div id="arrow-rows">
      <a class="bill-row" href="#">A bill</a>
      <ul class="event-rows"><li><div class="event-tile compact">An event</div></li></ul>
      <a class="todo-item todo-link" href="#">Something to do</a>
      <ul class="log-list"><li><a class="log-line log-link" href="#">A line of the log</a></li></ul>
    </div>`);
  });
  const rows = ['.bill-row', '.event-rows .event-tile.compact', '.todo-link', '.log-link'];
  const arrowOf = (selector: string) => page.locator(selector).evaluate(node => {
    const style = getComputedStyle(node, '::after');
    return { text: style.content, width: style.width, height: style.height, ink: style.backgroundColor, mask: style.maskImage || style.webkitMaskImage };
  });

  for (const selector of rows) {
    const arrow = await arrowOf(selector);
    // A mask drawn from the registry's chevron, not a text character, 20 px square, in the quiet ink.
    expect(arrow, selector).toMatchObject({ text: '""', width: '20px', height: '20px', ink: await paint(page, 'var(--muted)') });
    expect(arrow.mask, selector).toContain('data:image/svg+xml');
  }

  // A mask is painted with the background, which forced colours would turn into the page's colour and hide the arrow.
  await page.emulateMedia({ forcedColors: 'active' });
  for (const selector of rows) expect((await arrowOf(selector)).ink, selector).toBe(await paint(page, 'CanvasText'));
});
