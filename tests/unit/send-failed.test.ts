import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CALLED_OFF, initSendFailed } from '../../src/scripts/send-failed';

/**
 * A form that can't be sent. Astro's router tells the page a change is starting with an event that carries the loader it will use; when
 * the loader can't get a page it calls preventDefault(), and the router then opens the form's address afresh, losing what was typed.
 */

const MESSAGE = "Couldn't reach Kabooom, so that may not have gone through. Check your connection and try again.";
const alertText = () => document.querySelector('[data-send-failed] [role="alert"]')?.textContent ?? null;
const calledOff = vi.fn();

/** What the router does when a change starts: tells the page, then runs the loader it is left with. `answer` is how the loader ends. */
function change(answer: 'a page' | 'nothing' | 'overtaken', form: HTMLFormElement | null) {
  const overtaken = new AbortController();
  const event = Object.assign(new Event('astro:before-preparation', { cancelable: true }), {
    formData: form ? new FormData(form) : undefined,
    sourceElement: form?.querySelector('button') ?? undefined,
    signal: overtaken.signal,
    loader: async () => {
      if (answer === 'overtaken') overtaken.abort();
      if (answer !== 'a page') event.preventDefault();
    },
  });
  document.dispatchEvent(event);
  let finished = false;
  void event.loader().then(() => { finished = true; });
  return { finished: async () => { await new Promise(resolve => setTimeout(resolve, 5)); return finished; } };
}

beforeEach(() => {
  document.documentElement.removeAttribute('data-send-failed-ready');
  document.body.innerHTML = '<main><form method="POST"><input name="name" value="Karaoke"><button>Create event</button></form></main>';
  calledOff.mockReset();
  document.addEventListener(CALLED_OFF, calledOff);
  initSendFailed();
});
afterEach(() => { document.removeEventListener(CALLED_OFF, calledOff); });
const form = () => document.querySelector('form')!;

describe('a form that could not be sent', () => {
  it('leaves the page as it is and says so, instead of letting the router open the address afresh', async () => {
    const sent = change('nothing', form());
    // The router waits for its loader; one that never finishes never gets to the part that throws the page away.
    expect(await sent.finished()).toBe(false);
    expect(alertText()).toBe(MESSAGE);
    expect(form().querySelector('input')!.value).toBe('Karaoke');
  });

  it('tells the page the change is off, so what started with it can be put back', async () => {
    await change('nothing', form()).finished();
    expect(calledOff).toHaveBeenCalledOnce();
  });

  it('gives the keyboard back the button it was on, which went dead while the form was being sent', async () => {
    const button = form().querySelector('button')!;
    button.disabled = true;
    document.addEventListener(CALLED_OFF, () => { button.disabled = false; }, { once: true });
    await change('nothing', form()).finished();
    expect(document.activeElement).toBe(button);
  });

  it('leaves the keyboard where the person has moved it to since', async () => {
    const input = form().querySelector('input')!;
    input.focus();
    await change('nothing', form()).finished();
    expect(document.activeElement).toBe(input);
  });

  it('stops saying so once it is closed, or once anything is sent or opened', async () => {
    await change('nothing', form()).finished();
    document.querySelector<HTMLButtonElement>('[data-send-failed] button')!.click();
    expect(alertText()).toBeNull();
    await change('nothing', form()).finished();
    change('a page', form());
    expect(alertText()).toBeNull();
    // And it is only ever said once at a time.
    await change('nothing', form()).finished();
    await change('nothing', form()).finished();
    expect(document.querySelectorAll('[data-send-failed]')).toHaveLength(1);
  });
});

describe('everything else', () => {
  it.each([
    ['a form that was answered', 'a page', true],
    ['a form overtaken by another tap', 'overtaken', true],
    // With no connection the browser opens the address itself, and the service worker answers with the offline page.
    ['a link that could not be opened', 'nothing', false],
  ] as const)('%s is left to the router', async (_, answer, sent) => {
    expect(await change(answer, sent ? form() : null).finished()).toBe(true);
    expect(alertText()).toBeNull();
    expect(calledOff).not.toHaveBeenCalled();
  });
});
