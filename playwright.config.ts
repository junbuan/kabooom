import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  // One server and one database are shared by every test.
  workers: 1,
  reporter: [['list']],
  use: {
    // Always "localhost": Astro's origin check refuses form posts sent to 127.0.0.1.
    baseURL: 'http://localhost:4329',
    trace: 'off',
    // The site's service worker (public/sw.js) steps in between a page and the network. Most tests are about the pages, so it
    // stays out of their way; tests/e2e/offline.spec.ts lets it in.
    serviceWorkers: 'block',
    // `npm run test:e2e:dark` sets the phone to a dark appearance for every test, so every page the tests open is checked in dark too.
    colorScheme: process.env.E2E_COLOR_SCHEME === 'dark' ? 'dark' : 'light',
  },
  webServer: {
    command: 'npm run build && node tests/e2e/server.mjs',
    url: 'http://localhost:4329',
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
