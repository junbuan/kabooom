import type { APIRoute } from 'astro';
import { getDb } from '../../../lib/db/client';
import { RuleError } from '../../../lib/errors';
import { requireMember } from '../../../lib/events';
import { formatAmount } from '../../../lib/money';
import { MAX_PHOTO_BYTES, sniffImageType } from '../../../lib/receipts/photo';
import { getReceiptReader } from '../../../lib/receipts/reader';

/**
 * Reads the total off a receipt photo for the Add a bill form (spec §8.2). Members only. The photo is
 * read, never stored: saving the bill uploads it again.
 */

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/** Room for the form's other fields and multipart framing around the largest photo. */
const MAX_BODY_BYTES = MAX_PHOTO_BYTES + 64 * 1024;

export const POST: APIRoute = async ({ request, locals }) => {
  // The middleware already sends signed-out requests to sign in; this is a second lock.
  const user = locals.user;
  if (!user) return json({ error: 'signin' }, 401);
  // A body that says it's too big is refused before it is read.
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) return json({ error: 'photo' }, 400);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ error: 'photo' }, 400);
  }
  const eventId = form.get('eventId');
  try {
    if (typeof eventId !== 'string') throw new RuleError('not_found', 'Not found');
    await requireMember(getDb(), user, eventId);
  } catch (error) {
    if (error instanceof RuleError) return json({ error: 'not_found' }, 404);
    throw error;
  }

  const reader = getReceiptReader();
  if (!reader) return json({ unavailable: true }, 503);

  const photo = form.get('photo');
  if (!(photo instanceof File) || photo.size === 0 || photo.size > MAX_PHOTO_BYTES) return json({ error: 'photo' }, 400);
  const bytes = new Uint8Array(await photo.arrayBuffer());
  const contentType = sniffImageType(bytes);
  if (!contentType) return json({ error: 'photo' }, 400);

  const reading = await reader.read({ bytes, contentType });
  if (!reading) return json({ unreadable: true });
  // "1234.50": what the Total field takes, without "RM " or thousands commas.
  return json({ total: formatAmount(reading.totalSen).replace('RM ', '').replaceAll(',', ''), merchant: reading.merchant });
};
