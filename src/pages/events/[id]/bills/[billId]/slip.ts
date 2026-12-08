import type { APIRoute } from 'astro';
import { getBillSlip } from '../../../../../lib/bills/read';
import { getDb } from '../../../../../lib/db/client';
import { RuleError } from '../../../../../lib/errors';
import { imageResponse } from '../../../../../lib/image-response';

/**
 * The transfer slip someone attached to "I've paid", at `?person=<their key>`: for them, the payer and the organiser only
 * (review #21). A bank slip is never kept by the browser or a proxy.
 */
export const GET: APIRoute = async ({ params, url, locals }) => {
  const user = locals.user;
  if (!user) return new Response(null, { status: 404 });
  let slip: Awaited<ReturnType<typeof getBillSlip>>;
  try {
    slip = await getBillSlip(getDb(), user, params.billId ?? '', url.searchParams.get('person') ?? '', params.id ?? '');
  } catch (error) {
    if (error instanceof RuleError) return new Response(null, { status: 404 });
    throw error;
  }
  if (!slip) return new Response(null, { status: 404 });
  return imageResponse(slip, 'private, no-store');
};
