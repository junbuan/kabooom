import { describe, it, expect, vi } from 'vitest';
import { createRateService, ringgitFor, selectRates, type RateService } from '../../src/lib/rates';

/** Today's exchange rate (spec §6.2): asked of the Frankfurter service, kept for an hour, never required. */

const answer = (rate: unknown = 4.9046, date = '2026-12-04') =>
  new Response(JSON.stringify({ amount: 1, base: 'CHF', date, rates: { MYR: rate } }), { status: 200 });
const serving = (make: () => Response = () => answer()) => vi.fn<typeof fetch>(async () => make());

describe('the rate service', () => {
  it('asks for ringgit per unit, sending nothing but the currency codes', async () => {
    const fetcher = serving();
    expect(await createRateService({ fetch: fetcher }).getRate('CHF')).toEqual({ rate: 4.9046, date: '2026-12-04' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe('https://api.frankfurter.dev/v1/latest?base=CHF&symbols=MYR');
    expect(Object.keys(init ?? {}).sort()).toEqual(['headers', 'signal']);
    expect(init?.headers).toEqual({ accept: 'application/json' });
  });

  it('keeps an answer for an hour, then asks again', async () => {
    let now = 0;
    const fetcher = serving();
    const rates = createRateService({ fetch: fetcher, now: () => now });
    await rates.getRate('CHF');
    now = 3_599_000;
    await rates.getRate('CHF');
    expect(fetcher).toHaveBeenCalledTimes(1);
    now = 3_600_001;
    await rates.getRate('CHF');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['a server error', () => new Response('nope', { status: 500 }), undefined],
    ['an answer that is not JSON', () => new Response('not json', { status: 200 }), undefined],
    ['a rate of zero', () => answer(0), undefined],
    ['a rate that is not a number', () => answer('x'), undefined],
    ['a negative rate', () => answer(-1), undefined],
    ['a date that is not a date', () => answer(4.9046, '04/12/2026'), undefined],
  ])('gives nothing for %s, and tries again next time', async (_, make) => {
    const fetcher = serving(make);
    const rates = createRateService({ fetch: fetcher });
    expect(await rates.getRate('CHF')).toBeNull();
    expect(await rates.getRate('CHF')).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('gives nothing when the service never answers', async () => {
    const hangs = vi.fn<typeof fetch>(() => new Promise<Response>(() => {}));
    expect(await createRateService({ fetch: hangs, timeoutMs: 20 }).getRate('CHF')).toBeNull();
  });

  it('never asks about ringgit or a currency it does not list', async () => {
    const fetcher = serving();
    const rates = createRateService({ fetch: fetcher });
    expect(await rates.getRate('MYR')).toBeNull();
    expect(await rates.getRate('XYZ')).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('shares one request between simultaneous askers', async () => {
    const fetcher = serving();
    const rates = createRateService({ fetch: fetcher });
    const [first, second] = await Promise.all([rates.getRate('CHF'), rates.getRate('CHF')]);
    expect(first).toEqual(second);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe('ringgitFor', () => {
  const service: RateService = { getRate: async () => ({ rate: 4.9046, date: '2026-12-04' }) };
  const down: RateService = { getRate: async () => null };

  it('gives the ringgit amount for a total, as an amount box takes it', async () => {
    expect(await ringgitFor(service, '54.50', 'CHF')).toEqual({ ringgit: '267.30' });
    const yen: RateService = { getRate: async () => ({ rate: 0.026005, date: '2026-12-04' }) };
    expect(await ringgitFor(yen, '10,000', 'JPY')).toEqual({ ringgit: '260.05' });
  });

  it("says there is no rate when the total can't be read, the currency isn't listed, or the service has none", async () => {
    expect(await ringgitFor(service, 'abc', 'CHF')).toEqual({ problem: 'no_rate' });
    expect(await ringgitFor(service, '', 'CHF')).toEqual({ problem: 'no_rate' });
    expect(await ringgitFor(service, '54.50', 'XYZ')).toEqual({ problem: 'no_rate' });
    expect(await ringgitFor(down, '54.50', 'CHF')).toEqual({ problem: 'no_rate' });
  });

  it('says so when a rate was found but the total comes to less than a sen, or more than a bill can be', async () => {
    const rupiah: RateService = { getRate: async () => ({ rate: 0.00028, date: '2026-12-04' }) };
    expect(await ringgitFor(rupiah, '10', 'IDR')).toEqual({ problem: 'too_small' });
    expect(await ringgitFor(service, '25000.00', 'CHF')).toEqual({ problem: 'too_large' });
    // RM 99,999.99 is the most a bill can be.
    const exact: RateService = { getRate: async () => ({ rate: 1, date: '2026-12-04' }) };
    expect(await ringgitFor(exact, '99999.99', 'CHF')).toEqual({ ringgit: '99999.99' });
    expect(await ringgitFor(exact, '100000.00', 'CHF')).toEqual({ problem: 'too_large' });
  });
});

describe('choosing the service', () => {
  it('uses fake rates on this computer, and gives nothing for a currency they lack', async () => {
    const rates = selectRates({ RATES_FAKE: 'CHF=4.9046,THB=0.13' });
    expect(await rates.getRate('CHF')).toEqual({ rate: 4.9046, date: '2026-12-04' });
    expect(await rates.getRate('THB')).toEqual({ rate: 0.13, date: '2026-12-04' });
    expect(await rates.getRate('USD')).toBeNull();
  });

  it('refuses fake rates on Vercel, so real rates can never be switched off by mistake', () => {
    expect(() => selectRates({ RATES_FAKE: 'CHF=4.9046', VERCEL: '1' })).toThrow('RATES_FAKE is not allowed on Vercel');
  });

  it('uses the real service otherwise', () => {
    expect(typeof selectRates({}).getRate).toBe('function');
  });
});
