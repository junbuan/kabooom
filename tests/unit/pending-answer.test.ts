import { describe, it, expect, beforeEach, vi } from 'vitest';
import { initPendingAnswers, rememberAnswer, takeAnswer } from '../../src/scripts/pending-answer';
import { CALLED_OFF } from '../../src/scripts/send-failed';

/** An answer tapped on an invitation before signing in is kept in the browser through sign-in, for that invitation, for an hour. */

function keeper() {
  const kept = new Map<string, string>();
  return {
    kept,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => { kept.set(key, value); },
    removeItem: (key: string) => { kept.delete(key); },
  };
}

const HOUR = 60 * 60 * 1000;
const PATH = '/join/abc123';

describe('rememberAnswer and takeAnswer', () => {
  it('give back the answer kept for an invitation, once', () => {
    const k = keeper();
    rememberAnswer(k, PATH, 'going', 1000);
    expect(takeAnswer(k, PATH, 2000)).toBe('going');
    expect(takeAnswer(k, PATH, 2000)).toBeNull();
    expect(k.kept.size).toBe(0);
  });

  it('keep only the newest answer: tapping Maybe after Going is Maybe', () => {
    const k = keeper();
    rememberAnswer(k, PATH, 'going', 1000);
    rememberAnswer(k, PATH, 'maybe', 2000);
    expect(takeAnswer(k, PATH, 3000)).toBe('maybe');
  });

  it('leave an answer kept for another invitation where it is', () => {
    const k = keeper();
    rememberAnswer(k, '/join/other', 'declined', 1000);
    expect(takeAnswer(k, PATH, 2000)).toBeNull();
    expect(takeAnswer(k, '/join/other', 3000)).toBe('declined');
  });

  it('let an hour pass, and then throw it away', () => {
    const k = keeper();
    rememberAnswer(k, PATH, 'going', 0);
    expect(takeAnswer(k, PATH, HOUR)).toBe('going');
    rememberAnswer(k, PATH, 'going', 0);
    expect(takeAnswer(k, PATH, HOUR + 1)).toBeNull();
    expect(k.kept.size).toBe(0);
  });

  it('throw away anything that is not an answer, or is from the future, or is not even JSON', () => {
    const k = keeper();
    for (const raw of ['not json', '{}', JSON.stringify({ path: PATH, answer: 'invited', at: 1000 }), JSON.stringify({ path: PATH, answer: 'going', at: 9e12 }), JSON.stringify({ path: PATH, answer: 'going' }), 'null', '[]']) {
      k.setItem('kabooom:pending-answer', raw);
      expect(takeAnswer(k, PATH, 2000), raw).toBeNull();
      expect(k.kept.size, raw).toBe(0);
    }
  });

  it('go without when the browser keeps nothing', () => {
    const refusing = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); }, removeItem: () => { throw new Error('no'); } };
    expect(() => rememberAnswer(refusing, PATH, 'going')).not.toThrow();
    expect(takeAnswer(refusing, PATH)).toBeNull();
  });
});

describe('initPendingAnswers', () => {
  let k: ReturnType<typeof keeper>;
  beforeEach(() => { k = keeper(); document.body.innerHTML = ''; });

  const signedOut = () => {
    document.body.innerHTML = `<div class="invite-answer">`
      + ['going', 'maybe', 'declined'].map(a => `<a href="/signin?next=%2Fjoin%2Fabc123" data-pending-answer="${a}" data-pending-path="${PATH}">${a}</a>`).join('')
      + `</div>`;
  };
  const signedIn = () => {
    document.body.innerHTML = `<form method="POST" data-pending-answer-path="${PATH}">`
      + [['going', 'Going'], ['maybe', 'Maybe'], ['declined', "Can't go"]].map(([v, t]) => `<button type="submit" name="answer" value="${v}">${t}</button>`).join('')
      + `</form><p data-pending-status role="status"></p>`;
    const form = document.querySelector('form')!;
    form.requestSubmit = vi.fn();
    return form;
  };

  it('keeps the answer tapped on a signed-out invitation, and still follows the link', () => {
    signedOut();
    initPendingAnswers(document, k);
    const click = new MouseEvent('click', { cancelable: true, bubbles: true });
    document.querySelector<HTMLElement>('[data-pending-answer="maybe"]')!.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false);
    expect(takeAnswer(k, PATH)).toBe('maybe');
  });

  it('sends the answer found for a signed-in invitation, as if it had been tapped, and says so', () => {
    rememberAnswer(k, PATH, 'going');
    const form = signedIn();
    initPendingAnswers(document, k);
    expect(form.requestSubmit).toHaveBeenCalledTimes(1);
    expect((form.requestSubmit as ReturnType<typeof vi.fn>).mock.calls[0][0]).toBe(form.querySelector('button[value="going"]'));
    expect(document.querySelector('[data-pending-status]')!.textContent).toBe('Saving your answer: Going…');
    // Used once: another look finds nothing.
    expect(k.kept.size).toBe(0);
  });

  it('stops saying it is being saved when it could not be sent', () => {
    rememberAnswer(k, PATH, 'going');
    signedIn();
    initPendingAnswers(document, k);
    document.dispatchEvent(new Event(CALLED_OFF));
    expect(document.querySelector('[data-pending-status]')!.textContent).toBe('');
  });

  it("sends Can't go as it is written on its button", () => {
    rememberAnswer(k, PATH, 'declined');
    signedIn();
    initPendingAnswers(document, k);
    expect(document.querySelector('[data-pending-status]')!.textContent).toBe("Saving your answer: Can't go…");
  });

  it('sends nothing when nothing was tapped, when it was for another invitation, or when it is too old', () => {
    const form = signedIn();
    initPendingAnswers(document, k);
    expect(form.requestSubmit).not.toHaveBeenCalled();
    rememberAnswer(k, '/join/other', 'going');
    document.querySelector('form')!.removeAttribute('data-pending-ready');
    initPendingAnswers(document, k);
    expect(form.requestSubmit).not.toHaveBeenCalled();
    k.kept.clear();
    rememberAnswer(k, PATH, 'going', Date.now() - 2 * HOUR);
    document.querySelector('form')!.removeAttribute('data-pending-ready');
    initPendingAnswers(document, k);
    expect(form.requestSubmit).not.toHaveBeenCalled();
  });

  it('is safe to start twice on one page, and without anywhere to keep things', () => {
    rememberAnswer(k, PATH, 'going');
    const form = signedIn();
    initPendingAnswers(document, k);
    initPendingAnswers(document, k);
    expect(form.requestSubmit).toHaveBeenCalledTimes(1);
    expect(() => initPendingAnswers(document, null)).not.toThrow();
  });
});
