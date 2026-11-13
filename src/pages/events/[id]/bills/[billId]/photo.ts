import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { getBillPhoto } from '../../../../../lib/bills/read';
import { getDb } from '../../../../../lib/db/client';
import { bills } from '../../../../../lib/db/schema';
import { RuleError } from '../../../../../lib/errors';

/**
 * A bill's receipt photo, for members of its event (spec §8.4). It is only ever served as the image type
 * its bytes showed when it was stored, and the browser is told not to guess otherwise.
 */
export const GET: APIRoute = async ({ params, locals }) => {
  const user = locals.user;
  if (!user) return new Response(null, { status: 404 });
  const db = getDb();
  let photo: Awaited<ReturnType<typeof getBillPhoto>>;
  try {
    photo = await getBillPhoto(db, user, params.billId ?? '');
  } catch (error) {
    if (error instanceof RuleError) return new Response(null, { status: 404 });
    throw error;
  }
  const [bill] = await db.select({ eventId: bills.eventId }).from(bills).where(eq(bills.id, params.billId ?? ''));
  if (!photo || bill?.eventId !== params.id) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(photo.data), {
    headers: {
      'Content-Type': photo.contentType,
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
};
