import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INSTALL_HIDDEN_KEY, isInstalled, listenForInstall, needsManualInstall, renderInstall, resetInstall } from '../../src/scripts/install';

/** "Add to home screen": a card that shows only where Kabooom can be installed, and is gone once it is. */

const CARD = (dismissible = false) => `<section data-install ${dismissible ? 'data-install-dismissible' : ''} hidden>
  <p data-install-manual hidden>On an iPhone, tap Share, then Add to Home Screen.</p>
  <button data-install-button hidden>Add to home screen</button>
  ${dismissible ? '<button data-install-dismiss>Not now</button>' : ''}
</section>`;
const card = () => document.querySelector<HTMLElement>('[data-install]')!;
const q = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

/** The event Chrome sends when it can install a page: held back by Kabooom, asked later. */
function browserOffers(outcome: 'accepted' | 'dismissed' = 'accepted') {
  const prompt = vi.fn(async () => {});
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt, userChoice: Promise.resolve({ outcome }) });
  window.dispatchEvent(event);
  return { event, prompt };
}

function pretend(userAgent: string, standalone = false) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: standalone && query.includes('standalone'), media: query, addEventListener() {}, removeEventListener() {} }));
  Object.defineProperty(navigator, 'userAgent', { value: userAgent, configurable: true });
}

const CHROME = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36';
const SAFARI_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const CHROME_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0 Mobile/15E148 Safari/604.1';

beforeEach(() => {
  resetInstall();
  localStorage.clear();
  pretend(CHROME);
});
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; });

describe('the install card', () => {
  it('is hidden until the browser offers to install, and then asks the browser, not before', async () => {
    document.body.innerHTML = CARD();
    listenForInstall();
    renderInstall();
    expect(card().hidden).toBe(true);
    const { event, prompt } = browserOffers();
    // Kabooom holds the offer back so the card, not the browser's own bar, is where it is asked.
    expect(event.defaultPrevented).toBe(true);
    expect(card().hidden).toBe(false);
    expect(q('[data-install-button]').hidden).toBe(false);
    expect(prompt).not.toHaveBeenCalled();
    q('[data-install-button]').click();
    await vi.waitFor(() => expect(prompt).toHaveBeenCalledOnce());
    // Once accepted it is installed: the card goes.
    await vi.waitFor(() => expect(card().hidden).toBe(true));
  });

  it('goes when the person says no in the browser too: the offer is used up', async () => {
    document.body.innerHTML = CARD();
    listenForInstall();
    renderInstall();
    browserOffers('dismissed');
    q('[data-install-button]').click();
    await vi.waitFor(() => expect(card().hidden).toBe(true));
  });

  it('is never shown to an app that is already installed', () => {
    pretend(CHROME, true);
    document.body.innerHTML = CARD();
    listenForInstall();
    renderInstall();
    browserOffers();
    expect(isInstalled()).toBe(true);
    expect(card().hidden).toBe(true);
  });

  it('goes at once when the app gets installed some other way', () => {
    document.body.innerHTML = CARD();
    listenForInstall();
    renderInstall();
    browserOffers();
    expect(card().hidden).toBe(false);
    window.dispatchEvent(new Event('appinstalled'));
    expect(card().hidden).toBe(true);
  });

  it('keeps an offer that came before the page had a card, for the next page that has one', () => {
    listenForInstall();
    browserOffers();
    document.body.innerHTML = CARD();
    renderInstall();
    expect(card().hidden).toBe(false);
  });
});

describe('"Not now"', () => {
  it('hides a card that has it, and remembers, so it does not come back on the next page', () => {
    document.body.innerHTML = CARD(true);
    listenForInstall();
    renderInstall();
    browserOffers();
    expect(card().hidden).toBe(false);
    q('[data-install-dismiss]').click();
    expect(card().hidden).toBe(true);
    expect(localStorage.getItem(INSTALL_HIDDEN_KEY)).toBe('1');
    document.body.innerHTML = CARD(true);
    renderInstall();
    expect(card().hidden).toBe(true);
  });

  it('does not hide a card that has no "Not now": the Account page always says how', () => {
    localStorage.setItem(INSTALL_HIDDEN_KEY, '1');
    document.body.innerHTML = CARD(false);
    listenForInstall();
    renderInstall();
    browserOffers();
    expect(card().hidden).toBe(false);
  });
});

describe('an iPhone', () => {
  it('has no offer to wait for, so it is told how to do it by hand', () => {
    pretend(SAFARI_IPHONE);
    document.body.innerHTML = CARD();
    listenForInstall();
    renderInstall();
    expect(needsManualInstall()).toBe(true);
    expect(card().hidden).toBe(false);
    expect(q('[data-install-manual]').hidden).toBe(false);
    expect(q('[data-install-button]').hidden).toBe(true);
  });

  it('is only told so in Safari: Chrome on an iPhone cannot install, so it is left alone', () => {
    pretend(CHROME_IPHONE);
    document.body.innerHTML = CARD();
    listenForInstall();
    renderInstall();
    expect(needsManualInstall()).toBe(false);
    expect(card().hidden).toBe(true);
  });

  it('is not told when the app is already open from the home screen', () => {
    pretend(SAFARI_IPHONE, true);
    document.body.innerHTML = CARD();
    listenForInstall();
    renderInstall();
    expect(card().hidden).toBe(true);
  });

  it('a desktop that can not install is left alone', () => {
    pretend('Mozilla/5.0 (X11; Linux x86_64) Firefox/126.0');
    document.body.innerHTML = CARD();
    listenForInstall();
    renderInstall();
    expect(card().hidden).toBe(true);
  });
});
