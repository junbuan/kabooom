import type { APIRoute } from 'astro';
import { getDb } from '../../lib/db/client';
import { getPayQr } from '../../lib/profiles';

/** The signed-in person's own payment QR code, for the Account page. */
export const GET: APIRoute = async ({ locals }) => {
  const user = locals.user;
  if (!user) return new Response(null, { status: 404 });
  const qr = await getPayQr(getDb(), user.id);
  if (!qr) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(qr.data), {
    headers: {
      'Content-Type': qr.contentType,
      // Checked again on every view, so a replaced or removed code never lingers.
      'Cache-Control': 'private, no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
};
