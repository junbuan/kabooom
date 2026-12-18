import { afterEach, describe, expect, it } from 'vitest';
import { initMealSums, sumLine, withPlus } from '../../src/scripts/meal-sum';

/**
 * The meal box adds up (quick wins): a + key beside it, since a phone's number keypad has no "+", and a line under it saying what
 * the sum comes to. The server reads the sum itself (parseMinorSum); this is only the help while typing.
 */

describe('what the line under the box says', () => {
  it.each([
    ['18.90 + 6.50 + 3', 'MYR', '= RM 28.40'],
    ['18.90 + ', 'MYR', '= RM 18.90'],
    ['1,200 + 800', 'JPY', '= JPY 2,000'],
    ['54.50+10', 'CHF', '= CHF 64.50'],
  ])('%j in %s says %j', (value, currency, line) => expect(sumLine(value, currency)).toBe(line));

  it.each([
    ['', 'MYR'], ['18.90', 'MYR'], ['RM 18.90', 'MYR'], ['18.90 + chips', 'MYR'], ['18.90 + 6.', 'MYR'],
  ])('%j in %s says nothing: one amount, or a sum not finished yet', (value, currency) => expect(sumLine(value, currency)).toBe(''));
});

describe('what the + key types', () => {
  it.each([
    ['18.90', '18.90 + '],
    ['18.90 ', '18.90 + '],
    ['18.90 + 6.50', '18.90 + 6.50 + '],
  ])('after %j it types " + "', (before, after) => expect(withPlus(before)).toBe(after));

  it.each([[''], ['   '], ['18.90 + '], ['18.90 +']])('after %j it adds nothing: nothing to add to yet, or already waiting for one', before =>
    expect(withPlus(before)).toBe(before));
});

describe('the box on the page', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  const page = () => {
    document.body.innerHTML = `
      <form>
        <label for="meal">Your meal</label>
        <div class="meal-sum" data-meal-sum data-currency="MYR" data-sum-line="meal-sum">
          <input id="meal" name="meal" inputmode="decimal">
          <button type="button" data-add-amount aria-label="Add another amount" hidden>+</button>
        </div>
        <p id="meal-sum" class="sum-line" aria-live="polite"></p>
      </form>`;
    initMealSums();
    return {
      input: document.querySelector<HTMLInputElement>('#meal')!,
      key: document.querySelector<HTMLButtonElement>('[data-add-amount]')!,
      line: document.querySelector<HTMLElement>('#meal-sum')!,
    };
  };
  const type = (input: HTMLInputElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };

  it('shows the + key, which is hidden without a script', () => expect(page().key.hidden).toBe(false));

  it('types " + " at the end and keeps the box focused, so the keypad stays open', () => {
    const { input, key, line } = page();
    type(input, '18.90');
    input.focus();
    key.click();
    expect(input.value).toBe('18.90 + ');
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(input.value.length);
    expect(line.textContent).toBe('= RM 18.90');
  });

  it('keeps the box focused when the key is pressed, rather than moving the focus to the key', () => {
    const { input, key } = page();
    const pressed = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    key.dispatchEvent(pressed);
    expect(pressed.defaultPrevented).toBe(true);
    expect(input.value).toBe('');
  });

  it('says what the sum comes to as it is typed, and nothing for one amount', () => {
    const { input, line } = page();
    type(input, '18.90 + 6.50 + 3');
    expect(line.textContent).toBe('= RM 28.40');
    type(input, '18.90');
    expect(line.textContent).toBe('');
  });

  it('says the sum of a box that comes back filled in, as after a refusal', () => {
    document.body.innerHTML = `
      <div data-meal-sum data-currency="MYR" data-sum-line="s"><input value="10 + 5"><button type="button" data-add-amount hidden>+</button></div>
      <p id="s"></p>`;
    initMealSums();
    expect(document.querySelector('#s')!.textContent).toBe('= RM 15.00');
  });
});
