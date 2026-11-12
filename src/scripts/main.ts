import { initAuthForms } from './auth';
import { initLift } from './lift';

// Runs on the first load and after every client-side navigation.
document.addEventListener('astro:page-load', () => {
  initLift();
  initAuthForms();
});
