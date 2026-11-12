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
  },
  webServer: {
    command: 'npm run build && node tests/e2e/server.mjs',
    url: 'http://localhost:4329',
    reuseExistingServer: false,
    timeout: 180_000,
  },
  projects: [
    { name: 'desktop', use: { browserName: 'chromium', viewport: { width: 1280, height: 800 } } },
    { name: 'phone', use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
  ],
});
