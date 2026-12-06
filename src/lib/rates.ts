import { convertToSen, isSupportedCurrency, parseMinor, plainMinor, RINGGIT } from './currency';
import { env } from './env';
import { MAX_TOTAL_SEN } from './money';

/**
 * Today's exchange rate for a bill in another currency (spec §6.2). Asked of the Frankfurter service, which
 * republishes the European Central Bank's daily rates (free, no key). Kept for an hour for everyone. Never
 * required: when there is no rate the payer types the ringgit amount.
 */

/** Ringgit per one unit of the currency, and the day the European Central Bank published it (`YYYY-MM-DD`). */
export interface Rate { rate: number; date: string }
export interface RateService { getRate(code: string): Promise<Rate | null> }

export const RATE_URL = 'https://api.frankfurter.dev/v1/latest';
const HOUR_MS = 60 * 60 * 1000;
const TIMEOUT_MS = 4_000;

/**
 * The real service. A good answer is kept per currency for `ttlMs`; any failure (no answer in time, not 200,
 * not JSON, a rate that isn't a positive number, a date that isn't a date) gives null and is not kept, so the
 * next asker tries again. Asking at once for the same currency shares one request. Only the URL (the currency
 * codes) and an `accept` header are sent: nothing about who is asking.
 */
export function createRateService(opts: { fetch?: typeof fetch; now?: () => number; ttlMs?: number; timeoutMs?: number } = {}): RateService {
  const get = opts.fetch ?? fetch;
  const now = opts.now ?? Date.now;
  const ttlMs = opts.ttlMs ?? HOUR_MS;
  const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS;
  const kept = new Map<string, { rate: Rate; until: number }>();
  const asking = new Map<string, Promise<Rate | null>>();

  async function ask(code: string): Promise<Rate | null> {
    const signal = AbortSignal.timeout(timeoutMs);
    // The request stops on the signal; this also stops waiting on one that ignores it.
    const timedOut = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    try {
      const response = await Promise.race([get(`${RATE_URL}?base=${code}&symbols=${RINGGIT}`, { headers: { accept: 'application/json' }, signal }), timedOut]);
      if (!response.ok) return null;
      const body = (await Promise.race([response.json(), timedOut])) as { date?: unknown; rates?: Record<string, unknown> } | null;
      const rate = body?.rates?.[RINGGIT];
      const date = body?.date;
      if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) return null;
      if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
      return { rate, date };
    } catch {
      return null;
    }
  }

  return {
    async getRate(code) {
      if (code === RINGGIT || !isSupportedCurrency(code)) return null;
      const hit = kept.get(code);
      if (hit && hit.until > now()) return hit.rate;
      let pending = asking.get(code);
      if (!pending) {
        pending = ask(code).then(found => {
          if (found) kept.set(code, { rate: found, until: now() + ttlMs });
          return found;
        }).finally(() => asking.delete(code));
        asking.set(code, pending);
      }
      return pending;
    },
  };
}

/**
 * Chooses the service from settings. `RATES_FAKE` ("CHF=4.9046,THB=0.13") gives fixed rates at 4 Dec 2026 and
 * nothing for any other currency: for the tests and this computer only, never on Vercel.
 */
export function selectRates(vars: Record<string, string | undefined>): RateService {
  if (!vars.RATES_FAKE) return createRateService();
  if (vars.VERCEL) throw new Error('RATES_FAKE is not allowed on Vercel');
  const table = new Map(vars.RATES_FAKE.split(',').map((pair): [string, number] => {
    const [code, rate] = pair.split('=');
    return [code.trim(), Number(rate)];
  }));
  return {
    async getRate(code) {
      const rate = table.get(code);
      return rate !== undefined && rate > 0 ? { rate, date: '2026-12-04' } : null;
    },
  };
}

let shared: RateService | undefined;

/** The app's rate service, chosen on first use from the environment. */
export function getRates(): RateService {
  shared ??= selectRates({ RATES_FAKE: env('RATES_FAKE'), VERCEL: env('VERCEL') });
  return shared;
}

/**
 * What a total typed in `code` comes to in ringgit: the amount as an amount box takes it ("267.30"), or why there isn't
 * one. `no_rate` is for a total that can't be read, a currency that isn't listed, and a service with no rate; a rate
 * that was found can still give `too_small` (under a sen) or `too_large` (more than a bill can be).
 */
export type RinggitLookup = { ringgit: string } | { problem: 'no_rate' | 'too_small' | 'too_large' };

export async function ringgitFor(rates: RateService, total: string, code: string): Promise<RinggitLookup> {
  if (!isSupportedCurrency(code)) return { problem: 'no_rate' };
  const minor = parseMinor(total, code);
  if (minor === null || minor < 1) return { problem: 'no_rate' };
  const found = await rates.getRate(code);
  if (!found) return { problem: 'no_rate' };
  const sen = convertToSen(minor, code, found.rate);
  if (sen < 1) return { problem: 'too_small' };
  if (sen > MAX_TOTAL_SEN) return { problem: 'too_large' };
  return { ringgit: plainMinor(sen, RINGGIT) };
}
