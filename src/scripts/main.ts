import { initAuthForms } from './auth';
import { initLift } from './lift';
import { initRail } from './rail';

const env = {
  canHover: matchMedia('(hover: hover)').matches,
  reduce: matchMedia('(prefers-reduced-motion: reduce)').matches,
};

// The nav stays in place across page changes, so it is set up once: on the first page that has it.
// (Signed-out pages have none; it arrives with the first signed-in page.)
let railNav: HTMLElement | null = null;
function setUpRail(): void {
  const nav = document.querySelector<HTMLElement>('.rail nav');
  if (!nav || nav === railNav) return;
  railNav = nav;
  initRail(nav, env);
}

// Runs on the first load and after every client-side navigation.
document.addEventListener('astro:page-load', () => {
  setUpRail();
  initLift();
  initAuthForms();
});
