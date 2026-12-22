import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CALLED_OFF } from '../../src/scripts/send-failed';
import { holdUntil, initSubmitOnce } from '../../src/scripts/submit-once';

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

  // Long enough for a photo to go up a slow connection: a form let go too soon is tapped again, and makes a second bill.
  it('is sent again if nothing came back after thirty seconds, and not before', () => {
    page('<form method="POST"><button type="submit">Save</button></form>');
    send(form());
    vi.advanceTimersByTime(29_999);
    expect(button().disabled).toBe(true);
    vi.advanceTimersByTime(1);
    expect(button().disabled).toBe(false);
    expect(send(form())).toBe(false);
  });

  it('can be sent again at once when it could not be sent', () => {
    page('<form method="POST"><button type="submit">Save</button></form>');
    send(form());
    vi.advanceTimersByTime(0);
    document.dispatchEvent(new Event(CALLED_OFF));
    expect(button().disabled).toBe(false);
    expect(send(form())).toBe(false);
  });

  // The first send's half minute used to run on, and let go of the second send early.
  it('locks the next send for its own full time', () => {
    page('<form method="POST"><button type="submit">Save</button></form>');
    send(form());
    vi.advanceTimersByTime(20_000);
    document.dispatchEvent(new Event(CALLED_OFF));
    send(form());
    vi.advanceTimersByTime(20_000);
    expect(button().disabled).toBe(true);
    expect(send(form())).toBe(true);
    vi.advanceTimersByTime(10_000);
    expect(button().disabled).toBe(false);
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
    vi.advanceTimersByTime(30_000);
    expect(button('[data-auth="resend"]').disabled).toBe(true);
    expect(button('[type="submit"]').disabled).toBe(false);
  });
});

describe('a form that is still getting a photo ready', () => {
  /** What reaches the page router: the sends that nothing held back, and the button each was sent with. */
  const sent: (string | null)[] = [];
  const router = (event: Event) => { sent.push((event as SubmitEvent).submitter?.getAttribute('value') ?? null); event.preventDefault(); };
  beforeEach(() => {
    sent.length = 0;
    document.addEventListener('submit', router);
    page('<form method="POST"><button type="submit" name="op" value="save">Save</button><button type="submit" name="op" value="draft">Draft</button></form>');
  });
  afterEach(() => document.removeEventListener('submit', router));
  /** A photo that will be ready, or refused, when told. */
  const photo = () => {
    let settle!: (ready: boolean) => void;
    holdUntil(form(), new Promise<boolean>(resolve => { settle = resolve; }));
    return async (ready: boolean) => { settle(ready); await vi.advanceTimersByTimeAsync(0); };
  };

  it('waits, and is then sent by itself with the button that was tapped', async () => {
    const settle = photo();
    form().requestSubmit(button('[value="draft"]'));
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual([]);
    expect(button('[value="draft"]').disabled).toBe(true);
    // Tapping again while it waits sends nothing more.
    expect(send(form())).toBe(true);
    await settle(true);
    expect(sent).toEqual(['draft']);
    // It is on its way now, and locked like any other.
    expect(send(form())).toBe(true);
  });

  it('is not sent when the photo is refused, so the person can see why, and can then be sent without it', async () => {
    const settle = photo();
    form().requestSubmit(button());
    await settle(false);
    expect(sent).toEqual([]);
    expect(button().disabled).toBe(false);
    form().requestSubmit(button());
    expect(sent).toEqual(['save']);
  });

  it('waits for the newest photo when another is picked meanwhile', async () => {
    const first = photo();
    form().requestSubmit(button());
    const second = photo();
    await first(true);
    expect(sent).toEqual([]);
    await second(true);
    expect(sent).toEqual(['save']);
  });

  it('is sent straight away once the photo is ready', async () => {
    await photo()(true);
    form().requestSubmit(button());
    expect(sent).toEqual(['save']);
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
