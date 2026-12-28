import { afterEach, describe, expect, it, vi } from 'vitest';
import { addRequestSubmit } from '../../src/scripts/request-submit';

/**
 * `form.requestSubmit()` for browsers without it (Safari before 16). It is put on a stand-in here, not on this page's own forms: their
 * buttons send with requestSubmit themselves, which would go round and round. tests/e2e/request-submit.spec.ts does it for real.
 */

/** What a browser without it has, given ours. */
function added(): HTMLFormElement['requestSubmit'] {
  const proto = {} as HTMLFormElement;
  addRequestSubmit(proto);
  return proto.requestSubmit;
}
const form = () => document.querySelector<HTMLFormElement>('form')!;

afterEach(() => { document.body.innerHTML = ''; });

describe('addRequestSubmit', () => {
  it("leaves a browser's own alone", () => {
    const own = HTMLFormElement.prototype.requestSubmit;
    addRequestSubmit();
    expect(HTMLFormElement.prototype.requestSubmit).toBe(own);
  });

  it('taps the button it is given, and no other', () => {
    document.body.innerHTML = '<form><button name="answer" value="going">Going</button><button name="answer" value="maybe">Maybe</button></form>';
    const [going, maybe] = [...document.querySelectorAll('button')].map(button => vi.spyOn(button, 'click').mockImplementation(() => {}));
    added().call(form(), document.querySelector<HTMLButtonElement>('[value="maybe"]'));
    expect(maybe).toHaveBeenCalledTimes(1);
    expect(going).not.toHaveBeenCalled();
  });

  it.each([['nothing', undefined], ['null', null]])('given %s, sends the form once, without the name of any of its buttons, and leaves nothing behind', (_, submitter) => {
    document.body.innerHTML = '<form><input name="code" value="482913"><button name="op" value="delete">Delete</button></form>';
    const before = form().innerHTML;
    const sent: (HTMLElement | null)[] = [];
    form().addEventListener('submit', event => {
      event.preventDefault();
      sent.push((event as SubmitEvent).submitter);
    });
    added().call(form(), submitter);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.getAttribute('name') ?? null).toBeNull();
    expect(form().innerHTML).toBe(before);
  });

  it('sends nothing while the form is not filled in, as a tap would not', () => {
    document.body.innerHTML = '<form><input name="code" required></form>';
    const sent = vi.fn((event: Event) => event.preventDefault());
    form().addEventListener('submit', sent);
    added().call(form());
    expect(sent).not.toHaveBeenCalled();
    document.querySelector('input')!.value = '482913';
    added().call(form());
    expect(sent).toHaveBeenCalledTimes(1);
  });
});
