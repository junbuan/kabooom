import { and, desc, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import type { Db } from './db/client';
import { bills, events, participants, user } from './db/schema';
import { voteOpen } from './events';
import { eventWhenText } from './datetime';
import { billTotalText } from './bills/copy';
import type { SessionUser } from './session';

/**
 * Search (review suggestion 16): the events a person is in or invited to, and the bills of the events they are in, whose words
 * match. Only what the person could already open: an event's plan is searched only once they have answered it, as it is only shown
 * then. Case is ignored; `%`, `_` and `\` in what was typed mean themselves.
 */

/** A query shorter than this is not searched: one letter matches nearly everything. */
export const MIN_QUERY = 2;
/** The longest a query is read to. */
export const MAX_QUERY = 60;
/** How many of each kind of result are listed. */
export const RESULTS_EACH = 20;

/** What was typed, with runs of whitespace as one space, trimmed and cut to `MAX_QUERY` letters. */
export function cleanQuery(raw: string): string {
  return [...raw.replace(/\s+/g, ' ').trim()].slice(0, MAX_QUERY).join('').trim();
}

/** The `ilike` pattern for words typed by a person: what they typed, anywhere in the text, with the characters that mean something to `like` escaped. */
export function likePattern(query: string): string {
  return `%${query.replace(/[\\%_]/g, match => `\\${match}`)}%`;
}

export interface SearchEvent { id: string; title: string; place: string; when: string; answer: string; cancelled: boolean }
export interface SearchBill { id: string; eventId: string; eventTitle: string; line: string; status: 'open' | 'closed' }
export interface SearchResults { query: string; tooShort: boolean; events: SearchEvent[]; bills: SearchBill[] }

export async function search(db: Db, actor: SessionUser, raw: string, now = new Date()): Promise<SearchResults> {
  const query = cleanQuery(raw);
  if (query.length < MIN_QUERY) return { query, tooShort: query.length > 0, events: [], bills: [] };
  const pattern = likePattern(query);
  const like = (column: unknown) => sql`${column} ilike ${pattern} escape '\\'`;

  const mine = await db.select({ participant: participants, event: events, dateVoteOpen: voteOpen }).from(participants)
    .innerJoin(events, eq(events.id, participants.eventId))
    .where(and(
      eq(participants.userId, actor.id), isNull(participants.leftAt),
      or(like(events.title), like(events.location), and(ne(participants.answer, 'invited'), like(events.description))),
    ))
    .orderBy(desc(events.startsAt), desc(events.id)).limit(RESULTS_EACH);

  // Bills of events they have answered, found by what they were for.
  const memberOf = db.select({ id: participants.eventId }).from(participants)
    .where(and(eq(participants.userId, actor.id), isNull(participants.leftAt), ne(participants.answer, 'invited'), isNotNull(participants.eventId)));
  const found = await db.select({ bill: bills, eventTitle: events.title, payer: user.name }).from(bills)
    .innerJoin(events, eq(events.id, bills.eventId))
    .innerJoin(participants, eq(participants.id, bills.payerParticipantId))
    .leftJoin(user, eq(user.id, participants.userId))
    .where(and(inArray(bills.eventId, memberOf), like(bills.description)))
    .orderBy(desc(bills.createdAt), desc(bills.id)).limit(RESULTS_EACH);

  return {
    query, tooShort: false,
    events: mine.map(({ participant, event, dateVoteOpen }) => ({
      id: event.id, title: event.title, place: event.location,
      when: eventWhenText({ startsAt: event.startsAt, endsAt: event.endsAt, allDay: event.allDay, dateVoteOpen }, now),
      answer: participant.answer, cancelled: event.cancelledAt !== null,
    })),
    bills: found.map(({ bill, eventTitle, payer }) => ({
      id: bill.id, eventId: bill.eventId, eventTitle, status: bill.status as 'open' | 'closed',
      line: `${bill.description} · ${billTotalText(bill)} · paid by ${payer ?? 'a former member'}`,
    })),
  };
}
