import type { APIRoute } from 'astro';
import { getDb } from '../../lib/db/client';
import { imageResponse, qrCacheControl } from '../../lib/image-response';
import { getPayQr } from '../../lib/profiles';

/** The signed-in person's own payment QR code, for the Account page. */
export const GET: APIRoute = async ({ locals, url }) => {
  const user = locals.user;
  if (!user) return new Response(null, { status: 404 });
  const qr = await getPayQr(getDb(), user.id);
  if (!qr) return new Response(null, { status: 404 });
  return imageResponse(qr, qrCacheControl(qr, url));
};
