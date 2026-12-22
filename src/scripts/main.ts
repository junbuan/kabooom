import { swapFunctions } from 'astro:transitions/client';
import { initAuthForms } from './auth';
import { initCurrencyForm } from './currency-form';
import { initLift } from './lift';
import { initMealSums } from './meal-sum';
import { initMorph } from './morph';
import { initNotifications } from './notifications';
import { initPendingAnswers } from './pending-answer';
import { initPlanDays } from './plan-days';
import { initPrint } from './print';
import { listenForInstall, renderInstall } from './install';
import { initProgress } from './progress';
import { registerOfflinePage } from './offline';
import { initRail } from './rail';
import { initPhotoViewer } from './photo-viewer';
import { initPhotoShrink, initReceiptForm } from './receipt';
import { initSendFailed } from './send-failed';
import { initShareLinks } from './share-link';
import { initSplitDemo } from './split-demo';
import { initSubmitOnce } from './submit-once';
import { initContentSwap } from './swap';
import { initCopyText } from './copy-text';
import { initTheme } from './theme';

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

initProgress();
listenForInstall();
setUpRail();
// Order matters: the content swap is installed first, then the morph wraps it.
initContentSwap(swapFunctions);
initMorph(env);
initSubmitOnce();
initSendFailed();
registerOfflinePage();
// Light or dark: the button, and keeping the choice across page changes. The page is already in its theme by now (BaseHead.astro).
initTheme();

// Runs on the first load and after every client-side navigation.
document.addEventListener('astro:page-load', () => {
  setUpRail();
  initLift();
  initAuthForms();
  initReceiptForm();
  initCurrencyForm();
  initMealSums();
  initPhotoShrink();
  initPhotoViewer();
  initShareLinks();
  initNotifications();
  initPendingAnswers();
  initCopyText();
  initPrint();
  initPlanDays();
  renderInstall();
  initSplitDemo();
});
