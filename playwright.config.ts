import { defineConfig } from '@playwright/test';
import { BASE_URL, RESULTS_DIR, SLOT } from './tests/e2e/e2e-env.mjs';

export default defineConfig({
  testDir: 'tests/e2e',
  // One server and one database are shared by every test. To use more of a computer, run parts of the suite side by side, each with
  // its own (npm run test:e2e:parallel).
  workers: 1,
  outputDir: RESULTS_DIR,
  // Side by side, everything takes longer: a test that needs 6 seconds alone can need 15.
  timeout: SLOT === 0 ? 30_000 : 60_000,
  expect: { timeout: SLOT === 0 ? 5_000 : 10_000 },
  reporter: [['list']],
  use: {
    // Always "localhost": Astro's origin check refuses form posts sent to 127.0.0.1.
    baseURL: BASE_URL,
    trace: 'off',
    // Kept with the page's text in outputDir. On GitHub, both can be downloaded from the run.
    screenshot: 'only-on-failure',
    // The site's service worker (public/sw.js) steps in between a page and the network. Most tests are about the pages, so it
    // stays out of their way; tests/e2e/offline.spec.ts lets it in.
    serviceWorkers: 'block',
    // `npm run test:e2e:dark` sets the phone to a dark appearance for every test, so every page the tests open is checked in dark too.
    colorScheme: process.env.E2E_COLOR_SCHEME === 'dark' ? 'dark' : 'light',
  },
  webServer: {
    // scripts/e2e-parallel.mjs builds once for all its parts.
    command: process.env.E2E_BUILT ? 'node tests/e2e/server.mjs' : 'npm run build && node tests/e2e/server.mjs',
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 180_000,
  },
  projects: [
    // Signs in once and saves the session for the tests that only need "someone signed in".
    { name: 'setup', testMatch: /auth\.setup\.ts/, use: { browserName: 'chromium' } },
    { name: 'desktop', dependencies: ['setup'], use: { browserName: 'chromium', viewport: { width: 1280, height: 800 } } },
    { name: 'phone', dependencies: ['setup'], use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
  ],
});
