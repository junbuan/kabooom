import type { APIRoute } from 'astro';
import { getBillForUser, getBillsDashboard } from '../../../lib/bills/read';
import { billsCsv, csvFileName } from '../../../lib/bills/summary';
import { getDb } from '../../../lib/db/client';
import { RuleError } from '../../../lib/errors';

/**
 * An event's bills as a spreadsheet file, a row for each person on each bill, for the members of the event only. Anyone else gets
 * the same 404 as for an event that doesn't exist. It only reads, so being fetched ahead of time (a page prefetching its links)
 * changes nothing.
 */
export const GET: APIRoute = async ({ params, locals }) => {
  const user = locals.user;
  if (!user) return new Response(null, { status: 404 });
  const db = getDb();
  let body: string;
  let title: string;
  try {
    const dash = await getBillsDashboard(db, user, params.id ?? '');
    title = dash.eventTitle;
    // Oldest first, the way a person would list them in a sheet.
    const bills = await Promise.all([...dash.bills].reverse().map(bill => getBillForUser(db, user, bill.id)));
    body = billsCsv(bills);
  } catch (error) {
    if (error instanceof RuleError) return new Response(null, { status: 404 });
    throw error;
  }
  return new Response(body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${csvFileName(title)}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
};
