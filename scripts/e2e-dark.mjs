// Runs the browser tests with the phone set to a dark appearance (review #18), so every page they open is checked in dark as
// well as in light. Anything after the command goes to Playwright: `npm run test:e2e:dark -- tests/e2e/events.spec.ts`.
import { spawnSync } from 'node:child_process';

const result = spawnSync('npx', ['playwright', 'test', ...process.argv.slice(2)], {
  stdio: 'inherit',
  // npx is a script on Windows, which only a shell can start.
  shell: process.platform === 'win32',
  env: { ...process.env, E2E_COLOR_SCHEME: 'dark' },
});
process.exit(result.status ?? 1);
