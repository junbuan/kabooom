import type { APIRoute } from 'astro';
import { isSupportedCurrency, rateDateText, rateText, RINGGIT } from '../../lib/currency';
import { getRates } from '../../lib/rates';

/**
 * Today's rate for a currency, for the Add a bill form to fill in the ringgit amount (spec §6.2). Signed-in
 * people only. The browser asks Kabooom, not the rate service, so the service never sees who is asking and the
 * answer is kept for everyone.
 */

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export const GET: APIRoute = async ({ locals, url }) => {
  // The middleware already sends signed-out requests to sign in; this is a second lock.
  if (!locals.user) return json({ error: 'signin' }, 401);
  const code = url.searchParams.get('from') ?? '';
  if (code === RINGGIT || !isSupportedCurrency(code)) return json({ error: 'currency' }, 400);
  const found = await getRates().getRate(code);
  if (!found) return json({ unavailable: true }, 503);
  return json({ rate: found.rate, date: found.date, text: rateText(code, found.rate), dateText: rateDateText(found.date) });
};
