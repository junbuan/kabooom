import { test } from '@playwright/test';
import { sweepEveryPage } from './sweep';

test.skip(({ isMobile }) => isMobile, 'It sets its own sizes.');

test('every page that changed holds up at five widths, in light', async ({ browser }) => {
  await sweepEveryPage(browser, 'light');
});
