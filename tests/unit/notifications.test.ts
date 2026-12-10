import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { initNotifications } from '../../src/scripts/notifications';

/** The page's own script marks what it showed as seen once it is really on screen, and the bell follows. */

const page = (extra = '') => {
  document.body.innerHTML = `<aside class="rail"><nav><a href="/notifications" data-nav="notifications" data-unread="3" aria-label="Notifications, 3 new"><span class="dot"></span><span class="badge">3</span></a></nav></aside>`
    + `<main data-todo="0" data-unread="3"><section data-mark-read-from="5" data-mark-read-to="9"><form action="/api/notifications/read"><button>Mark all as read</button></form></section>${extra}</main>`;
};
const bell = () => document.querySelector<HTMLElement>('[data-nav="notifications"]')!;

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ marked: 3 }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { vi.unstubAllGlobals(); });
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe('initNotifications', () => {
  it('posts the range the page showed, and clears the bell and the button', async () => {
    page();
    initNotifications();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/notifications/read');
    expect(init.method).toBe('POST');
    expect((init.body as FormData).get('from')).toBe('5');
    expect((init.body as FormData).get('to')).toBe('9');
    expect(bell().hasAttribute('data-unread')).toBe(false);
    expect(bell().querySelector('.badge')!.textContent).toBe('');
    expect(bell().getAttribute('aria-label')).toBe('Notifications');
    expect(document.querySelector('main')!.dataset.unread).toBe('0');
    expect(document.querySelector('form')).toBeNull();
  });

  it('only counts down what it marked, so one that came in meanwhile still shows', async () => {
    page();
    document.querySelector('main')!.dataset.unread = '5';
    initNotifications();
    await settle();
    expect(bell().dataset.unread).toBe('2');
    expect(bell().getAttribute('aria-label')).toBe('Notifications, 2 new');
  });

  it('does nothing on a page with nothing new', async () => {
    document.body.innerHTML = '<main data-todo="0" data-unread="0"><section></section></main>';
    initNotifications();
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('asks once for a page, however often it is started', async () => {
    page();
    initNotifications();
    initNotifications();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('waits until the page is looked at when it was opened in the background', async () => {
    page();
    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    initNotifications();
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    state.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    state.mockRestore();
  });

  it('leaves everything as it is when the server says no, so the button can still be used', async () => {
    page();
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }));
    initNotifications();
    await settle();
    expect(bell().dataset.unread).toBe('3');
    expect(document.querySelector('form')).not.toBeNull();
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    page();
    initNotifications();
    await settle();
    expect(bell().dataset.unread).toBe('3');
  });
});
