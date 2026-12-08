import type { APIRoute } from 'astro';
import { calendarFileName, eventCalendar } from '../../../lib/calendar';
import { getDb } from '../../../lib/db/client';
import { siteUrl } from '../../../lib/env';
import { RuleError } from '../../../lib/errors';
import { getEventForUser, type EventView } from '../../../lib/events';

/**
 * An event as a calendar file, for the members of the event only (review suggestion 6). There is nothing to add while its date
 * is still being voted on, or once it is cancelled; anyone else gets the same 404 as for an event that doesn't exist.
 */
export const GET: APIRoute = async ({ params, locals }) => {
  const user = locals.user;
  if (!user) return new Response(null, { status: 404 });
  let event: EventView;
  try {
    event = await getEventForUser(getDb(), user, params.id ?? '');
  } catch (error) {
    if (error instanceof RuleError) return new Response(null, { status: 404 });
    throw error;
  }
  if (!event.you.joined || event.dateVoteOpen || event.cancelled) return new Response(null, { status: 404 });
  const body = eventCalendar({
    id: event.id, title: event.title, place: event.place, plan: event.plan,
    startsAt: event.startsAt, endsAt: event.endsAt, allDay: event.allDay, baseUrl: siteUrl(),
  }, new Date());
  return new Response(body, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="${calendarFileName(event.title)}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
};
