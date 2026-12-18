import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { RATE_UNAVAILABLE } from '../../src/lib/messages';
import { initCurrencyForm } from '../../src/scripts/currency-form';

/** The Add a bill form's live ringgit amount (spec §6.2): today's rate fills it in, and what the person types wins. */

const RATES: Record<string, { rate: number; date: string; text: string; dateText: string }> = {
  CHF: { rate: 4.9046, date: '2026-12-04', text: '1 CHF = RM 4.9046', dateText: '4 Dec' },
  THB: { rate: 0.13, date: '2026-12-04', text: '1 THB = RM 0.1300', dateText: '4 Dec' },
};
const CHF_HINT = "Today's rate: 1 CHF = RM 4.9046 (European Central Bank, 4 Dec). Change it to what your bank charged.";
const ONLY_FOREIGN = "Only for a bill in another currency. Left empty, Kabooom uses today's rate.";

let form: HTMLFormElement;
const select = () => form.querySelector<HTMLSelectElement>('select[name="currency"]')!;
const total = () => form.querySelector<HTMLInputElement>('input[name="total"]')!;
const box = () => form.querySelector<HTMLInputElement>('input[name="ringgit"]')!;
const field = () => form.querySelector<HTMLElement>('[data-ringgit-field]')!;
const hint = () => form.querySelector<HTMLElement>('[data-rate-hint]')!;

const choose = (code: string) => { select().value = code; select().dispatchEvent(new Event('change', { bubbles: true })); };
const type = (input: HTMLInputElement, value: string) => { input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); };
/** Lets the stubbed fetch answer and the script react. */
const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));
const answering = (code: string) => ({ ok: true, json: async () => RATES[code] });

function build(currencyControl = '<select name="currency"><option value="MYR">MYR</option><option value="CHF">CHF</option><option value="THB">THB</option><option value="NOK">NOK</option></select>') {
  document.body.innerHTML = `<form data-currency-form>
    <input name="total" />${currencyControl}
    <div class="field" data-ringgit-field><input name="ringgit" /><p data-rate-hint>${ONLY_FOREIGN}</p></div>
  </form>`;
  form = document.querySelector('form')!;
}

let fetcher: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetcher = vi.fn(async (url: string) => answering(new URL(url, 'http://localhost').searchParams.get('from')!));
  vi.stubGlobal('fetch', fetcher);
  build();
});
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; });

describe('initCurrencyForm', () => {
  it("fills the ringgit amount from today's rate, and says which rate", async () => {
    initCurrencyForm();
    choose('CHF');
    type(total(), '54.50');
    await settle();
    expect(box().value).toBe('267.30');
    expect(hint().textContent).toBe(CHF_HINT);
    expect(fetcher).toHaveBeenCalledWith('/api/rates?from=CHF', expect.anything());
  });

  it('asks once for each currency', async () => {
    initCurrencyForm();
    choose('CHF');
    type(total(), '54.50');
    type(total(), '60.00');
    await settle();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(box().value).toBe('294.28');
  });

  it('leaves what the person typed, and starts afresh for another currency', async () => {
    initCurrencyForm();
    choose('CHF');
    type(total(), '54.50');
    await settle();
    type(box(), '270.00');
    type(total(), '60.00');
    await settle();
    expect(box().value).toBe('270.00');
    choose('THB');
    await settle();
    expect(box().value).toBe('7.80');
    expect(hint().textContent).toContain('1 THB = RM 0.1300');
  });

  it('fills it again when the person empties the box', async () => {
    initCurrencyForm();
    choose('CHF');
    type(total(), '54.50');
    await settle();
    type(box(), '270.00');
    type(box(), '');
    type(total(), '60.00');
    await settle();
    expect(box().value).toBe('294.28');
  });

  it('hides and empties the field for ringgit, and shows it again for another currency', async () => {
    initCurrencyForm();
    choose('CHF');
    type(total(), '54.50');
    await settle();
    choose('MYR');
    await settle();
    expect(field().hidden).toBe(true);
    expect(box().value).toBe('');
    expect(hint().textContent).toBe(ONLY_FOREIGN);
    choose('CHF');
    await settle();
    expect(field().hidden).toBe(false);
    expect(box().value).toBe('267.30');
  });

  it('keeps the box empty when the total cannot be read', async () => {
    initCurrencyForm();
    choose('CHF');
    type(total(), 'lots');
    await settle();
    expect(box().value).toBe('');
    expect(hint().textContent).toBe(CHF_HINT);
  });

  it('says there is no rate when the lookup fails, leaving the box alone, and tries again next time', async () => {
    fetcher.mockRejectedValueOnce(new Error('offline'));
    initCurrencyForm();
    choose('NOK');
    type(total(), '100');
    await settle();
    expect(box().value).toBe('');
    expect(hint().textContent).toBe(RATE_UNAVAILABLE);
    fetcher.mockImplementation(async () => answering('CHF'));
    choose('CHF');
    await settle();
    expect(hint().textContent).toBe(CHF_HINT);
  });

  it('treats a refusal from the server as no rate', async () => {
    fetcher.mockResolvedValue({ ok: false, status: 503, json: async () => ({ unavailable: true }) });
    initCurrencyForm();
    choose('NOK');
    type(total(), '100');
    await settle();
    expect(hint().textContent).toBe(RATE_UNAVAILABLE);
  });

  it('never lets a slower earlier answer overwrite a newer one', async () => {
    const slow: { resolve: (value: unknown) => void } = { resolve: () => {} };
    fetcher.mockImplementation(async (url: string) => {
      const code = new URL(url, 'http://localhost').searchParams.get('from')!;
      return code === 'CHF' ? new Promise(resolve => { slow.resolve = resolve; }) : answering(code);
    });
    initCurrencyForm();
    type(total(), '54.50');
    choose('CHF');
    choose('THB');
    await settle();
    expect(box().value).toBe('7.09');
    slow.resolve(answering('CHF'));
    await settle();
    expect(box().value).toBe('7.09');
    expect(hint().textContent).toContain('1 THB');
  });

  it('keeps what the form came back with, such as a typed ringgit amount', async () => {
    build();
    box().value = '45.00';
    select().value = 'NOK';
    total().value = '100';
    initCurrencyForm();
    type(total(), '110');
    await settle();
    expect(box().value).toBe('45.00');
  });

  it("goes on following the total when the form came back holding the amount it had filled in", async () => {
    // The save was refused for another reason: nobody typed the 267.30, the script did, so a new total moves it.
    build();
    select().value = 'CHF';
    total().value = '54.50';
    box().value = '267.30';
    initCurrencyForm();
    await settle();
    expect(box().value).toBe('267.30');
    type(total(), '64.50');
    await settle();
    expect(box().value).toBe('316.35');
  });

  it("keeps an amount the form came back with that isn't what today's rate gives", async () => {
    build();
    select().value = 'CHF';
    total().value = '54.50';
    box().value = '270.00';
    initCurrencyForm();
    await settle();
    type(total(), '64.50');
    await settle();
    expect(box().value).toBe('270.00');
  });

  it('is left alone on the edit form, where the currency is fixed', async () => {
    build('<input type="hidden" name="currency" value="CHF" />');
    box().value = '267.30';
    initCurrencyForm();
    type(total(), '60.00');
    await settle();
    expect(fetcher).not.toHaveBeenCalled();
    expect(box().value).toBe('267.30');
    expect(field().hidden).toBe(false);
    expect(hint().textContent).toBe(ONLY_FOREIGN);
  });

  it('is safe to call again on the same form', async () => {
    initCurrencyForm();
    initCurrencyForm();
    choose('CHF');
    type(total(), '54.50');
    await settle();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
