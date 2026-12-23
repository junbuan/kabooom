import { test as base } from '@playwright/test';

export { expect } from '@playwright/test';
export type { Browser, Locator, Page, Route } from '@playwright/test';

/**
 * Playwright's `test`, with one thing added: the windows a test opens for itself (`browser.newContext()`, for a second person) are
 * closed when it ends. Playwright closes only the one it hands the test. Left open, they pile up to over a hundred by the end of a
 * run, until the browser is too busy to draw the page being tested, and what is kept of a failure shows other tests' pages too.
 */
export const test = base.extend<{ closeWindows: void }>({
  closeWindows: [async ({ browser }, use) => {
    await use();
    // Playwright has its pictures of a failure by now, and keeps the text of the first window closed: the first the test opened.
    for (const context of browser.contexts()) await context.close();
  }, { auto: true }],
});
