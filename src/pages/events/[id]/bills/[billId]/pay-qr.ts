import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { getBillPayerQr } from '../../../../../lib/bills/read';
import { getDb } from '../../../../../lib/db/client';
import { bills } from '../../../../../lib/db/schema';
import { RuleError } from '../../../../../lib/errors';

/**
 * The payer's payment QR code, for members of the bill's event (spec §6.10). Served only as the image type
 * its bytes showed when it was saved.
 */
export const GET: APIRoute = async ({ params, locals }) => {
  const user = locals.user;
  if (!user) return new Response(null, { status: 404 });
  const db = getDb();
  let qr: Awaited<ReturnType<typeof getBillPayerQr>>;
  try {
    qr = await getBillPayerQr(db, user, params.billId ?? '');
  } catch (error) {
    if (error instanceof RuleError) return new Response(null, { status: 404 });
    throw error;
  }
  const [bill] = await db.select({ eventId: bills.eventId }).from(bills).where(eq(bills.id, params.billId ?? ''));
  if (!qr || bill?.eventId !== params.id) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(qr.data), {
    headers: {
      'Content-Type': qr.contentType,
      'Cache-Control': 'private, no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
};
