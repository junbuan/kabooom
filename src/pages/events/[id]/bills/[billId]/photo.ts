import type { APIRoute } from 'astro';
import { getBillPhoto } from '../../../../../lib/bills/read';
import { getDb } from '../../../../../lib/db/client';
import { RuleError } from '../../../../../lib/errors';
import { imageResponse } from '../../../../../lib/image-response';

/** A bill's receipt photo, for members of its event (spec §8.4). */
export const GET: APIRoute = async ({ params, locals }) => {
  const user = locals.user;
  if (!user) return new Response(null, { status: 404 });
  let photo: Awaited<ReturnType<typeof getBillPhoto>>;
  try {
    photo = await getBillPhoto(getDb(), user, params.billId ?? '', params.id ?? '');
  } catch (error) {
    if (error instanceof RuleError) return new Response(null, { status: 404 });
    throw error;
  }
  if (!photo) return new Response(null, { status: 404 });
  return imageResponse(photo, 'private, max-age=3600');
};
