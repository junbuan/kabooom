import { test, expect, type Page } from '@playwright/test';
import { AINA, expectAccessible } from './helpers';

// The light and dark button, from the personal site: it turns every page light or dark, remembers the choice, and where there is no
// choice yet the device decides. (tests/e2e/dark.spec.ts is about a device set to dark; these are about the button.)

// These start from a device set to light whatever the run is set to (`npm run test:e2e:dark` sets every other test's device to dark),
// and the one about a device set to dark says so for itself.
test.use({ colorScheme: 'light' });

const LIGHT_BG = 'rgb(253, 247, 234)';
const DARK_BG = 'rgb(27, 29, 21)';
const background = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const toggle = (page: Page) => page.getByRole('button', { name: 'Dark mode' });
const browserBar = (page: Page) => page.evaluate(() => [...document.querySelectorAll('meta[name="theme-color"]')].map(meta => meta.getAttribute('content')));
const saved = (page: Page) => page.evaluate(() => localStorage.getItem('theme'));

test.describe('signed out', () => {
  test('a device set to light: the button turns the landing page dark, and it stays dark after a reload', async ({ page }) => {
    await page.goto('/');
    await expect(toggle(page)).toBeVisible();
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
    expect(await background(page)).toBe(LIGHT_BG);

    await toggle(page).click();
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect.poll(() => background(page)).toBe(DARK_BG);
    expect(await saved(page)).toBe('dark');
    // The browser's own bar follows the page, not the device: both tags say dark now.
    expect(await browserBar(page)).toEqual(['#1B1D15', '#1B1D15']);
    await expectAccessible(page);

    await page.reload();
    // No wrong colours first: already dark when the page is first looked at.
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await background(page)).toBe(DARK_BG);
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');

    await toggle(page).click();
    await expect.poll(() => background(page)).toBe(LIGHT_BG);
    expect(await saved(page)).toBe('light');
    expect(await browserBar(page)).toEqual(['#FDF7EA', '#FDF7EA']);
    await expectAccessible(page);
  });

  test('the choice goes with you to the next page, and the next page\'s own button agrees', async ({ page }) => {
    await page.goto('/');
    await toggle(page).click();
    await expect.poll(() => background(page)).toBe(DARK_BG);
    await page.getByRole('link', { name: /sign in/i }).first().click();
    await page.waitForURL('**/signin');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await background(page)).toBe(DARK_BG);
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
    expect(await browserBar(page)).toEqual(['#1B1D15', '#1B1D15']);
    await expectAccessible(page);
  });

  test('it works from the keyboard', async ({ page }) => {
    await page.goto('/signin');
    await toggle(page).focus();
    await expect(toggle(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Space');
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
  });

  test('is a small button in the corner, easy to hit, clear of the page', async ({ page }) => {
    await page.goto('/');
    const box = (await toggle(page).boundingBox())!;
    const { width } = page.viewportSize()!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y).toBeGreaterThanOrEqual(0);
  });
});

test.describe('a device set to dark', () => {
  test.use({ colorScheme: 'dark' });

  test('is followed until a choice is made, and the choice beats it', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
    expect(await saved(page)).toBeNull();

    await toggle(page).click();
    await expect.poll(() => background(page)).toBe(LIGHT_BG);
    expect(await saved(page)).toBe('light');
    // Scrollbars and form controls are drawn light too, though the device says dark.
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('light');
    await page.reload();
    expect(await background(page)).toBe(LIGHT_BG);
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
  });
});

test.describe('signed in', () => {
  test.use({ storageState: AINA });

  test('the button is in the nav, and the choice holds across page changes without a reload', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.rail').getByRole('button', { name: 'Dark mode' })).toBeVisible();
    await toggle(page).click();
    await expect.poll(() => background(page)).toBe(DARK_BG);

    // Client-side page changes: the nav stays, and so does the theme.
    for (const name of ['Events', 'Activity', 'Account', 'Home']) {
      await page.locator('.rail nav').getByRole('link', { name }).click();
      await expect(page.locator('.rail nav').getByRole('link', { name })).toHaveAttribute('aria-current', 'page');
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      expect(await background(page), name).toBe(DARK_BG);
      await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
      expect(await browserBar(page), name).toEqual(['#1B1D15', '#1B1D15']);
    }
    await expectAccessible(page);

    // The same choice is waiting on a brand new page.
    await page.goto('/events');
    expect(await background(page)).toBe(DARK_BG);
    await expectAccessible(page);
  });

  test('pressing it does not move the nav\'s highlight or count as a page', async ({ page }) => {
    await page.goto('/events');
    await expect(page.locator('.rail nav [aria-current="page"]')).toHaveCount(1);
    await toggle(page).click();
    await expect(page.locator('.rail nav [aria-current="page"]')).toHaveCount(1);
    await expect(page.locator('.rail nav [aria-current="page"]')).toHaveAttribute('data-nav', 'events');
    await expect(page).toHaveURL(/\/events$/);
  });
});

test.describe('where it sits', () => {
  test.skip(({ isMobile }) => isMobile, 'It sets its own sizes.');
  test.use({ storageState: AINA });

  // The system font on Linux is one of the widest in common use; asking for it by name makes a layout that only fits a narrow font fail here.
  const WIDE_FONT = ':root { --font: "DejaVu Sans", sans-serif; }';
  const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!;

  for (const width of [320, 340, 360, 375, 390, 768, 1149]) {
    test(`${width} px: the nav and the button sit side by side, both on the screen, and neither overlaps the other`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/');
      await page.addStyleTag({ content: WIDE_FONT });
      const nav = await box(page, '.rail nav');
      const button = await box(page, '.rail .theme-btn');
      expect(nav.x, 'nav left').toBeGreaterThanOrEqual(0);
      expect(button.x + button.width, 'button right').toBeLessThanOrEqual(width);
      expect(nav.x + nav.width, 'nav ends before the button').toBeLessThan(button.x);
      expect(button.width).toBeGreaterThanOrEqual(44);
      expect(button.height).toBeGreaterThanOrEqual(44);
      // Level with the nav, and neither is cut off at the bottom.
      expect(Math.abs((button.y + button.height / 2) - (nav.y + nav.height / 2))).toBeLessThanOrEqual(1);
      expect(nav.y + nav.height).toBeLessThanOrEqual(800);
      // Every nav item still has room for its name and is still a target worth hitting.
      for (const item of await page.locator('.rail nav a').all()) {
        const itemBox = (await item.boundingBox())!;
        expect(itemBox.width).toBeGreaterThanOrEqual(44);
        const label = (await item.locator('.label').boundingBox())!;
        expect(label.x, 'a name is cut off on the left').toBeGreaterThanOrEqual(itemBox.x - 0.5);
        expect(label.x + label.width, 'a name is cut off on the right').toBeLessThanOrEqual(itemBox.x + itemBox.width + 0.5);
      }
      // The pair of pills is centred on the screen.
      const pill = await box(page, '.rail .theme-wrap');
      expect(Math.abs(nav.x - (width - (pill.x + pill.width)))).toBeLessThanOrEqual(2);
    });
  }

  // Someone who has turned their text size up. Text sized in rem grows with it (setting the root size is how this simulates that), but
  // the nav's names sit in items of a fixed width, so on a small phone they have to stop growing before they leave their item or run
  // into the name beside them. This is measured in the font people are given, once it has loaded, and not in the widest system font
  // above: that is wider than the font any phone shows, and a cap that held the names in it would hold them back for no one.
  // The widths are either side of each step in the item width (349/350 and 379/380), and the widest.
  const SITE_FONT = 'Atkinson Hyperlegible Next Variable';
  const largeText = (percent: number) => `html { font-size: ${percent}%; }`;
  const nameSizes = (page: Page) => page.locator('.rail nav a .label').evaluateAll(labels => labels.map(label => parseFloat(getComputedStyle(label).fontSize)));
  // Names measured in whatever stands in for the font while it loads would prove nothing, so make sure the real one is there.
  const inSiteFont = async (page: Page) => {
    await page.evaluate(async font => { await document.fonts.load(`600 14px "${font}"`, 'Home Events Activity Account'); }, SITE_FONT);
    const loaded = await page.evaluate(font => [...document.fonts].some(face => face.status === 'loaded' && face.family.replace(/["']/g, '') === font), SITE_FONT);
    expect(loaded, `${SITE_FONT} has loaded`).toBe(true);
    expect(await page.locator('.rail nav a .label').first().evaluate(label => getComputedStyle(label).fontFamily), 'the names are set in it').toContain(SITE_FONT);
  };

  // 130% is the size the names have to hold at. 200%, the most that accessibility guidance asks text to survive, is where the cap does
  // the holding: at 130% it bites nowhere, so only the larger size would notice if it were missing or too generous.
  for (const percent of [130, 200]) {
    for (const width of [320, 349, 350, 379, 380, 390, 1149]) {
      test(`${width} px, text at ${percent}%: every name stays inside its item and clear of the next name`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await page.goto('/');
        await page.addStyleTag({ content: largeText(percent) });
        await inSiteFont(page);
        let previousEnd: number | null = null;
        for (const item of await page.locator('.rail nav a').all()) {
          const itemBox = (await item.boundingBox())!;
          const label = (await item.locator('.label').boundingBox())!;
          const name = await item.locator('.label').textContent();
          expect(label.x, `${name} is cut off on the left`).toBeGreaterThanOrEqual(itemBox.x - 0.5);
          expect(label.x + label.width, `${name} is cut off on the right`).toBeLessThanOrEqual(itemBox.x + itemBox.width + 0.5);
          // Two names read as two words only if there is about a word space between them.
          if (previousEnd !== null) expect(label.x - previousEnd, `${name} runs into the name before it`).toBeGreaterThanOrEqual(3);
          previousEnd = label.x + label.width;
        }
      });
    }
  }

  test('at the normal text size the names are 11 px at every phone width: the cap bites only on enlarged text', async ({ page }) => {
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/');
      expect(await nameSizes(page), `${width} px`).toEqual([11, 11, 11, 11]);
    }
  });

  test('the names follow the text size up to 130% at every phone width: 14.3 px, not held back where they fit', async ({ page }) => {
    for (const width of [320, 349, 350, 379, 380, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/');
      await page.addStyleTag({ content: largeText(130) });
      for (const size of await nameSizes(page)) expect(size, `${width} px`).toBeCloseTo(14.3, 1);
    }
  });

  test('wide screen: under the nav, lined up with it, and its name slides out beside it', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    const nav = await box(page, '.rail nav');
    const button = await box(page, '.rail .theme-btn');
    expect(button.y).toBeGreaterThan(nav.y + nav.height);
    expect(Math.abs((button.x + button.width / 2) - (nav.x + nav.width / 2))).toBeLessThanOrEqual(1);
    await expect(page.locator('.rail .theme-btn .label')).toBeHidden();
    await toggle(page).hover();
    await expect(page.locator('.rail .theme-btn .label')).toBeVisible();
    await expect(page.locator('.rail .theme-btn .label')).toHaveText('Light mode');
    await toggle(page).click();
    await expect(page.locator('.rail .theme-btn .label')).toHaveText('Dark mode');
  });

  test('the page is not pushed sideways by it, in either theme', async ({ page }) => {
    for (const width of [320, 1150]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/');
      for (const press of [false, true]) {
        if (press) await toggle(page).click();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${width} px`).toBe(true);
      }
      await page.evaluate(() => localStorage.clear());
    }
  });
});

test.describe('the pages without a nav', () => {
  test.skip(({ isMobile }) => isMobile, 'It sets its own sizes.');

  for (const [name, path, signedIn] of [['the landing page', '/', false], ['sign-in', '/signin', false], ['page not found', '/no-such-page', true]] as const) {
    test(`the corner button is clear of the words on ${name}, at three widths`, async ({ browser }) => {
      const context = await browser.newContext({ storageState: signedIn ? AINA : { cookies: [], origins: [] } });
      const page = await context.newPage();
      for (const [width, height] of [[320, 640], [390, 844], [1280, 800]] as const) {
        await page.setViewportSize({ width, height });
        await page.goto(path);
        await expect(page.locator('.theme-corner')).toBeVisible();
        const box = (await page.locator('.theme-corner').boundingBox())!;
        const covered = await page.evaluate(({ x, y, width: w, height: h }) => [...document.querySelectorAll('main *')]
          .filter(el => {
            if (el.children.length || (el.textContent ?? '').trim() === '') return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && r.left < x + w && r.right > x && r.top < y + h && r.bottom > y;
          })
          .map(el => `${el.tagName}: ${el.textContent!.trim().slice(0, 30)}`), box);
        expect(covered, `${name}, ${width} px`).toEqual([]);
      }
      await context.close();
    });
  }

  test('Google\'s button keeps its own dark look, for a chosen theme and for a device alone', async ({ browser }) => {
    // Hidden in the test runs until Google sign-in is configured, so a button of the same class stands in for it.
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await page.goto('/signin');
    const look = () => page.evaluate(() => {
      let button = document.getElementById('google-probe');
      if (!button) {
        button = document.createElement('button');
        button.id = 'google-probe';
        button.className = 'google-btn';
        button.textContent = 'Sign in with Google';
        document.body.append(button);
      }
      const style = getComputedStyle(button);
      return { background: style.backgroundColor, color: style.color, border: style.borderTopColor };
    });
    const LIGHT = { background: 'rgb(255, 255, 255)', color: 'rgb(31, 31, 31)', border: 'rgb(116, 119, 117)' };
    const DARK = { background: 'rgb(19, 19, 20)', color: 'rgb(227, 227, 227)', border: 'rgb(142, 145, 143)' };
    expect(await look()).toEqual(LIGHT);
    await toggle(page).click();
    await expect.poll(look).toEqual(DARK);
    await toggle(page).click();
    await expect.poll(look).toEqual(LIGHT);
    // A browser running no script has no theme on the page, so the device decides, as it did before the button.
    await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(look).toEqual(DARK);
    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(look).toEqual(LIGHT);
    await context.close();
  });
});
