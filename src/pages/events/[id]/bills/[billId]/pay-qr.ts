import type { APIRoute } from 'astro';
import { getBillPayerQr } from '../../../../../lib/bills/read';
import { getDb } from '../../../../../lib/db/client';
import { RuleError } from '../../../../../lib/errors';
import { imageResponse, qrCacheControl } from '../../../../../lib/image-response';

/** The payer's payment QR code, for members of the bill's event (spec §6.10). */
export const GET: APIRoute = async ({ params, locals, url }) => {
  const user = locals.user;
  if (!user) return new Response(null, { status: 404 });
  let qr: Awaited<ReturnType<typeof getBillPayerQr>>;
  try {
    qr = await getBillPayerQr(getDb(), user, params.billId ?? '', params.id ?? '');
  } catch (error) {
    if (error instanceof RuleError) return new Response(null, { status: 404 });
    throw error;
  }
  if (!qr) return new Response(null, { status: 404 });
  return imageResponse(qr, qrCacheControl(qr, url));
};
