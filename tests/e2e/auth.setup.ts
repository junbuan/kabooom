import { test as setup } from '@playwright/test';
import { AINA, signIn } from './helpers';

// Runs once before the other projects. Tests that only need "someone signed in" reuse this session
// instead of signing in again; tests about signing in or out make their own account.
setup('sign in once as Aina', async ({ page }) => {
  await signIn(page, 'aina@example.com', 'Aina');
  await page.context().storageState({ path: AINA });
});
