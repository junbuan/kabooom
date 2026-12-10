import { describe, it, expect } from 'vitest';
import { render, dom } from './helpers';
import AnswerButtons from '../../src/components/AnswerButtons.astro';

const props = { action: '/events/e1', hidden: { eventId: 'e1' } };
const buttonsOf = async (extra: Record<string, unknown> = {}) =>
  [...dom(await render(AnswerButtons, { ...props, ...extra })).querySelectorAll<HTMLButtonElement>('button[name="answer"]')];

describe('AnswerButtons', () => {
  it('offers Going, Maybe and Can\'t go, each led by its own icon', async () => {
    const buttons = await buttonsOf();
    expect(buttons.map(b => b.getAttribute('value'))).toEqual(['going', 'maybe', 'declined']);
    expect(buttons.map(b => b.textContent?.trim())).toEqual(['Going', 'Maybe', "Can't go"]);
    expect(buttons.map(b => b.querySelector('svg')?.getAttribute('data-icon'))).toEqual(['check', 'help', 'x']);
    // The icon is drawn before the words, and is hidden from screen readers, so each button is still named by its words alone.
    for (const button of buttons) {
      expect(button.firstElementChild?.tagName.toLowerCase()).toBe('svg');
      expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it.each([['going', [true, false, false]], ['maybe', [false, true, false]], ['declined', [false, false, true]]] as const)(
    'presses only %s when that is the current answer', async (current, pressed) => {
      expect((await buttonsOf({ current })).map(b => b.getAttribute('aria-pressed') === 'true')).toEqual(pressed);
    });

  it('presses none for an invitation that has not been answered', async () => {
    for (const current of [undefined, 'invited'])
      expect((await buttonsOf({ current })).map(b => b.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'false']);
  });
});
