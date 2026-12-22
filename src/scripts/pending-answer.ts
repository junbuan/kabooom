import { CALLED_OFF } from './send-failed';

/**
 * An answer tapped on an invitation before signing in, kept through sign-in. Someone who opens a friend's link, taps Going and
 * is then asked to sign in shouldn't have to tap Going again afterwards. The answer waits in the browser, never in the link: it is
 * only ever the answer this browser's person tapped, so opening a link can't join anyone. It is kept for an hour, for that one
 * invitation, and taken out the moment it is used.
 */

const KEY = 'kabooom:pending-answer';
const TTL_MS = 60 * 60 * 1000;
export const ANSWERS = ['going', 'maybe', 'declined'] as const;
export type PendingAnswer = (typeof ANSWERS)[number];

/** Where the answer waits; a page that can't keep anything (a private window that refuses) just goes without. */
type Keeper = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Keeps `answer` for the invitation at `path` (`/join/<token>` or `/invite/<token>`), in place of any earlier one. */
export function rememberAnswer(keeper: Keeper, path: string, answer: PendingAnswer, now = Date.now()): void {
  try {
    keeper.setItem(KEY, JSON.stringify({ path, answer, at: now }));
  } catch {
    // Nowhere to keep it: the person taps again after signing in, as they always did.
  }
}

/**
 * The answer kept for the invitation at `path`, taken out so it is used once. One for another invitation, or an hour old, or that
 * isn't an answer at all is left alone if it is another's, and thrown away if it is stale.
 */
export function takeAnswer(keeper: Keeper, path: string, now = Date.now()): PendingAnswer | null {
  try {
    const raw = keeper.getItem(KEY);
    if (!raw) return null;
    const kept = JSON.parse(raw) as { path?: unknown; answer?: unknown; at?: unknown };
    const fresh = typeof kept.at === 'number' && now - kept.at >= 0 && now - kept.at <= TTL_MS;
    if (!fresh || !ANSWERS.includes(kept.answer as PendingAnswer)) {
      keeper.removeItem(KEY);
      return null;
    }
    if (kept.path !== path) return null;
    keeper.removeItem(KEY);
    return kept.answer as PendingAnswer;
  } catch {
    try { keeper.removeItem(KEY); } catch { /* nothing to remove it from */ }
    return null;
  }
}

/** The keeper this browser gives, or null when it gives none. */
function browserKeeper(): Keeper | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Wires a page. Signed out, tapping an answer on an invitation (`a[data-pending-answer]`, which leads on to sign-in) keeps it. Signed in,
 * a form that takes the answer (`form[data-pending-answer-path]`) finds the one kept for its invitation and sends it, saying so,
 * as if it had been tapped now. Safe to call on every page load.
 */
export function initPendingAnswers(doc: Document = document, keeper: Keeper | null = browserKeeper()): void {
  if (!keeper) return;
  for (const link of doc.querySelectorAll<HTMLAnchorElement>('a[data-pending-answer]')) {
    if (link.dataset.pendingReady !== undefined) continue;
    link.dataset.pendingReady = '';
    link.addEventListener('click', () => {
      const answer = link.dataset.pendingAnswer as PendingAnswer;
      const path = link.dataset.pendingPath;
      if (path && ANSWERS.includes(answer)) rememberAnswer(keeper, path, answer);
    });
  }
  for (const form of doc.querySelectorAll<HTMLFormElement>('form[data-pending-answer-path]')) {
    if (form.dataset.pendingReady !== undefined) continue;
    form.dataset.pendingReady = '';
    const answer = takeAnswer(keeper, form.dataset.pendingAnswerPath ?? '');
    const button = answer ? form.querySelector<HTMLButtonElement>(`button[name="answer"][value="${answer}"]`) : null;
    if (!answer || !button) continue;
    const status = doc.querySelector<HTMLElement>('[data-pending-status]');
    if (status) {
      status.textContent = `Saving your answer: ${button.textContent?.trim()}…`;
      doc.addEventListener(CALLED_OFF, () => { status.textContent = ''; }, { once: true });
    }
    form.requestSubmit(button);
  }
}
