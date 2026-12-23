/**
 * "Add to home screen": the browser offers to install Kabooom with a `beforeinstallprompt` event (Chrome and most Android browsers); an
 * iPhone or iPad has no such event, so it is told how to do it by hand. A card marked `data-install` shows only where one of those is true
 * and Kabooom isn't already installed. Its button asks the browser's own question; "Not now" (on a card that has it) hides the card
 * until the person clears their browser's data. Nothing is stored beyond that choice, and without scripts there is no card.
 */

interface InstallOffer extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** What is remembered when someone says "Not now". */
export const INSTALL_HIDDEN_KEY = 'kabooom:install-hidden';

let offer: InstallOffer | null = null;
let installed = false;
let listening = false;

/** Whether Kabooom is already open as an installed app. */
export function isInstalled(): boolean {
  return installed
    || (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches)
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/**
 * An iPhone or iPad in Safari, which can install a page but never says so. An iPad says it is a Mac; only its touch screen, which no Mac
 * has, tells them apart.
 */
export function needsManualInstall(userAgent = navigator.userAgent, touchPoints = navigator.maxTouchPoints): boolean {
  const apple = /iphone|ipad|ipod/i.test(userAgent) || (/macintosh/i.test(userAgent) && touchPoints > 1);
  return apple && !/crios|fxios|edgios|opios/i.test(userAgent);
}

function hiddenByPerson(): boolean {
  try { return localStorage.getItem(INSTALL_HIDDEN_KEY) === '1'; } catch { return false; }
}

/** Shows or hides each card for what is true now. */
export function renderInstall(root: ParentNode = document): void {
  for (const card of root.querySelectorAll<HTMLElement>('[data-install]')) {
    const button = card.querySelector<HTMLButtonElement>('[data-install-button]');
    const manual = card.querySelector<HTMLElement>('[data-install-manual]');
    const canAsk = offer !== null;
    const byHand = !canAsk && needsManualInstall();
    const away = isInstalled() || (card.hasAttribute('data-install-dismissible') && hiddenByPerson());
    if (button) button.hidden = !canAsk;
    if (manual) manual.hidden = !byHand;
    card.hidden = away || !(canAsk || byHand);
    if (card.dataset.installReady === undefined) {
      card.dataset.installReady = '';
      button?.addEventListener('click', async () => {
        if (!offer) return;
        const asked = offer;
        offer = null;
        try {
          await asked.prompt();
          const { outcome } = await asked.userChoice;
          if (outcome === 'accepted') installed = true;
        } catch {
          // The browser declined to ask: nothing to show.
        }
        renderInstall();
      });
      card.querySelector<HTMLButtonElement>('[data-install-dismiss]')?.addEventListener('click', () => {
        try { localStorage.setItem(INSTALL_HIDDEN_KEY, '1'); } catch { /* it just comes back next time */ }
        renderInstall();
      });
    }
  }
}

/** Listens for the browser's offer, once, from the first page: it can arrive before a page has finished loading. */
export function listenForInstall(): void {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('beforeinstallprompt', event => {
    // Held back, so the card (and not the browser's own bar) is where it is asked.
    event.preventDefault();
    offer = event as InstallOffer;
    renderInstall();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    offer = null;
    renderInstall();
  });
}

/** For tests: forget everything this module remembers. */
export function resetInstall(): void {
  offer = null;
  installed = false;
  listening = false;
}
