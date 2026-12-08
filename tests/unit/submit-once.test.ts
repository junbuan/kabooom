import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initSubmitOnce } from '../../src/scripts/submit-once';

const page = (inner: string) => { document.body.innerHTML = inner; };
const form = () => document.querySelector<HTMLFormElement>('form')!;
const button = (selector = 'button') => document.querySelector<HTMLButtonElement>(selector)!;
/** Sends the form the way a browser does: a cancelable submit event that bubbles. Returns whether something cancelled it. */
function send(target: HTMLFormElement): boolean {
  const event = new Event('submit', { bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event.defaultPrevented;
}

beforeEach(() => {
  vi.useFakeTimers();
  initSubmitOnce();
});
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('a form sent by a double tap', () => {
  it('goes once: the second send is cancelled', () => {
    page('<form method="POST"><button type="submit">Create event</button></form>');
    expect(send(form())).toBe(false);
    expect(send(form())).toBe(true);
    expect(send(form())).toBe(true);
  });

  it('keeps its buttons enabled until the send is under way, so the tapped one is still sent, then disables them', () => {
    page('<form method="post"><button type="submit" name="op" value="close">Close bill</button><button type="submit" name="op" value="reopen">Reopen</button></form>');
    send(form());
    expect([...document.querySelectorAll('button')].map(b => b.disabled)).toEqual([false, false]);
    vi.advanceTimersByTime(0);
    expect([...document.querySelectorAll('button')].map(b => b.disabled)).toEqual([true, true]);
  });

  it('sets up once however many pages ask for it, and stops the repeat before the page router sees it', () => {
    initSubmitOnce();
    initSubmitOnce();
    page('<form method="POST"><button type="submit">Save</button></form>');
    const router = vi.fn();
    document.addEventListener('submit', router);
    expect(send(form())).toBe(false);
    expect(send(form())).toBe(true);
    expect(router).toHaveBeenCalledTimes(1);
    document.removeEventListener('submit', router);
  });

  it('is sent again if nothing came back after ten seconds', () => {
    page('<form method="POST"><button type="submit">Save</button></form>');
    send(form());
    vi.advanceTimersByTime(0);
    expect(button().disabled).toBe(true);
    vi.advanceTimersByTime(10_000);
    expect(button().disabled).toBe(false);
    expect(send(form())).toBe(false);
  });

  it('starts afresh when the browser restores the page from its memory', () => {
    page('<form method="POST"><button type="submit">Save</button></form>');
    send(form());
    vi.advanceTimersByTime(0);
    const restored = new Event('pageshow');
    Object.defineProperty(restored, 'persisted', { value: true });
    window.dispatchEvent(restored);
    expect(button().disabled).toBe(false);
    expect(send(form())).toBe(false);
  });

  it('leaves a button that was disabled to begin with disabled', () => {
    page('<form method="POST"><button type="submit">Save</button><button type="button" disabled data-auth="resend">Later</button></form>');
    send(form());
    vi.advanceTimersByTime(10_000);
    expect(button('[data-auth="resend"]').disabled).toBe(true);
    expect(button('[type="submit"]').disabled).toBe(false);
  });
});

describe('forms it leaves alone', () => {
  it.each([
    ['one that reads (GET)', '<form method="GET"><button type="submit">Search</button></form>'],
    ['one that says it may be sent again', '<form method="POST" data-allow-repeat><button type="submit">Add</button></form>'],
    ['one the sign-in page runs itself', '<form method="POST" data-auth="code-form"><button type="submit">Sign in</button></form>'],
  ])('%s', (_, markup) => {
    page(markup);
    expect(send(form())).toBe(false);
    expect(send(form())).toBe(false);
    vi.advanceTimersByTime(0);
    expect(button().disabled).toBe(false);
  });
});
