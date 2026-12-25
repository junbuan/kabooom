import type { APIRoute } from 'astro';
import { markRead } from '../../../lib/activity';
import { getDb } from '../../../lib/db/client';

/**
 * Marks the notifications a page showed as seen. The page's script posts here once it has really been looked at (a browser that
 * fetches a page ahead of a tap runs no script, so that clears nothing), and "Mark all as read" posts here without a script. Each says
 * which lines it showed, `from` the oldest `to` the newest, so one that arrived since, or sits on an older page, stays new.
 */

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/** A line number as the page wrote it: a whole number of up to 15 digits, or null. */
function lineNumber(value: FormDataEntryValue | null): number | null {
  return typeof value === 'string' && /^[1-9]\d{0,14}$/.test(value) ? Number(value) : null;
}

export const POST: APIRoute = async ({ request, locals, redirect }) => {
  // The middleware already sends signed-out requests to sign in; this is a second lock.
  const user = locals.user;
  if (!user) return json({ error: 'signin' }, 401);
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ error: 'form' }, 400);
  }
  const from = lineNumber(form.get('from'));
  const to = lineNumber(form.get('to'));
  const wantsJson = (request.headers.get('accept') ?? '').includes('application/json');
  if (from === null || to === null || from > to) return wantsJson ? json({ error: 'range' }, 400) : redirect('/notifications', 303);
  const marked = await markRead(getDb(), user.id, { from, to });
  return wantsJson ? json({ marked }) : redirect('/notifications', 303);
};
