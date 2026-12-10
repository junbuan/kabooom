import { setBell } from './rail';

/**
 * Marks what a Notifications page showed as seen, once the page really is on screen. A prefetch (hovering the nav) fetches a page but
 * runs none of its script, so it never clears anything; and a page opened in a background tab waits until it is looked at. Without
 * this script, "Mark all as read" does the same. The nav's bell follows at once.
 */
export function initNotifications(doc: Document = document): void {
  const shown = doc.querySelector<HTMLElement>('[data-mark-read-from][data-mark-read-to]');
  if (!shown || shown.dataset.markReadSent !== undefined) return;
  shown.dataset.markReadSent = '';

  const send = async () => {
    const body = new FormData();
    body.append('from', shown.dataset.markReadFrom ?? '');
    body.append('to', shown.dataset.markReadTo ?? '');
    try {
      const response = await fetch('/api/notifications/read', { method: 'POST', body, credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (!response.ok) return;
      const { marked } = (await response.json()) as { marked?: number };
      const main = doc.querySelector<HTMLElement>('main');
      const link = doc.querySelector<HTMLElement>('.rail a[data-nav="notifications"]');
      if (main && link) {
        const left = Math.max(0, (Math.floor(Number(main.dataset.unread)) || 0) - (typeof marked === 'number' ? marked : 0));
        main.dataset.unread = String(left);
        setBell(link, left, main.dataset.todo === '1');
      }
      // Nothing left to mark: the button has done its job.
      shown.querySelector('form[action="/api/notifications/read"]')?.remove();
    } catch {
      // The page still says what is new, and the button is still there to try again.
    }
  };

  if (doc.visibilityState === 'visible') void send();
  else doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'visible') void send(); }, { once: true });
}
