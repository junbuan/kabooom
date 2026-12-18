import { and, asc, eq, gte, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import type { Db } from './db/client';
import { emailLog, eventDateOptions, eventDateVotes, events, participants, profiles, user } from './db/schema';
import { conflict, notFound } from './errors';
import { CANCELLED, requireOrganiser } from './events';
import type { Mailer } from './mail/mailer';
import { noticeEmail } from './mail/templates';
import type { NoticeKind } from './notice';
import { muteLink } from './notify';
import type { SessionUser } from './session';

/**
 * Nudging the people who haven't voted (review suggestion 9): while an event's date is being voted on, the organiser can email
 * everyone going or maybe going who hasn't ticked a date, asking them to. Each person is nudged once a day at most, however often
 * it is tapped: their nudge is written down, under the event's lock, before it is sent. Someone who muted the event or turned notice
 * emails off is left alone.
 */

export interface VoteNudgeDeps { db: Db; mailer: Mailer; baseUrl: string }

/** How long before someone may be nudged again. */
export const VOTE_NUDGE_GAP_MS = 24 * 60 * 60 * 1000;
const SEND_TIMEOUT_MS = 6_000;
const AT_ONCE = 4;

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('The mail server took too long')), ms); });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Green when someone was nudged, blue when there was nothing to do (everyone had voted, or had been nudged lately). */
export const voteNudgeKind = ({ sent }: { sent: number }): NoticeKind => (sent > 0 ? 'done' : 'info');

/** Says how a round of nudges went, in one line. */
export function summariseVoteNudge({ sent, recent }: { sent: number; recent: number }): string {
  const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
  if (sent === 0 && recent === 0) return 'Everyone has voted, or has asked not to be emailed.';
  if (sent === 0) return `${recent === 1 ? 'That person was' : `All ${recent} were`} nudged less than a day ago. Try again tomorrow.`;
  return `Nudged ${people(sent)}.${recent > 0 ? ` ${recent === 1 ? '1 more was' : `${recent} more were`} nudged less than a day ago.` : ''}`;
}

/**
 * Emails each member who is going or maybe going and has ticked no date, unless nudged in the last day. Says how many were
 * emailed and how many were left because they had been nudged too recently. Only the organiser, only while the vote is open.
 */
export async function nudgeVoters(deps: VoteNudgeDeps, actor: SessionUser, eventId: string, now = new Date()): Promise<{ sent: number; recent: number }> {
  await requireOrganiser(deps.db, actor, eventId);
  const claimed = await deps.db.transaction(async tx => {
    // The event's row first, "for no key update": two taps at once count one after the other, so nobody is nudged twice.
    const [event] = await tx.select({ title: events.title, cancelledAt: events.cancelledAt }).from(events).where(eq(events.id, eventId)).for('no key update');
    if (!event) throw notFound();
    if (event.cancelledAt) throw conflict(CANCELLED);
    const [open] = await tx.select({ id: eventDateOptions.id }).from(eventDateOptions).where(eq(eventDateOptions.eventId, eventId)).limit(1);
    if (!open) throw conflict('There is no date vote to nudge.');
    const waiting = await tx.select({
      participantId: participants.id, name: user.name, email: user.email, off: profiles.noticesOff, mutedAt: participants.mutedAt,
    }).from(participants)
      .innerJoin(user, eq(user.id, participants.userId))
      .leftJoin(profiles, eq(profiles.userId, user.id))
      .where(and(
        eq(participants.eventId, eventId), inArray(participants.answer, ['going', 'maybe']), isNull(participants.leftAt), isNotNull(participants.userId),
        ne(participants.userId, actor.id),
        sql`not exists (select 1 from ${eventDateVotes} v inner join ${eventDateOptions} o on o.id = v.option_id where v.participant_id = ${participants.id} and o.event_id = ${eventId})`,
      ))
      .orderBy(asc(participants.invitedAt), asc(participants.id));
    const askable = waiting.filter(person => !person.off && !person.mutedAt);
    const recentRows = askable.length === 0 ? [] : await tx.select({ participantId: emailLog.participantId }).from(emailLog)
      .where(and(
        eq(emailLog.kind, 'vote_nudge'), inArray(emailLog.participantId, askable.map(person => person.participantId)), ne(emailLog.status, 'failed'),
        gte(emailLog.createdAt, new Date(now.getTime() - VOTE_NUDGE_GAP_MS)),
      ));
    const recent = new Set(recentRows.map(row => row.participantId));
    const due = askable.filter(person => !recent.has(person.participantId));
    const logs = due.length === 0 ? [] : await tx.insert(emailLog)
      .values(due.map(person => ({ kind: 'vote_nudge', toEmail: person.email, sentBy: actor.id, participantId: person.participantId, status: 'pending', createdAt: now })))
      .returning({ id: emailLog.id, participantId: emailLog.participantId });
    return { title: event.title, due, logOf: new Map(logs.map(log => [log.participantId, log.id])), recent: recent.size };
  });

  let sent = 0;
  let next = 0;
  const worker = async () => {
    for (let person = claimed.due[next++]; person; person = claimed.due[next++]) {
      const logId = claimed.logOf.get(person.participantId);
      const content = noticeEmail({
        subject: `Which dates work for ${claimed.title}?`,
        headline: `${actor.name} is waiting for you to pick the dates that work for ${claimed.title}.`,
        lines: [`Tick every date you can make. ${actor.name} picks one once everyone has.`],
        link: `${deps.baseUrl}/events/${eventId}`, linkLabel: 'Pick your dates', accountLink: `${deps.baseUrl}/account`,
        // Muting stops these nudges, and only members are nudged, so each can mute it.
        muteLink: muteLink(deps.baseUrl, eventId),
      });
      try {
        await withTimeout(deps.mailer.send({ to: person.email, ...content }), SEND_TIMEOUT_MS);
        sent += 1;
        if (logId !== undefined) await deps.db.update(emailLog).set({ status: 'sent' }).where(eq(emailLog.id, logId));
      } catch (error) {
        if (logId !== undefined) await deps.db.update(emailLog).set({ status: 'failed', error: error instanceof Error ? error.message : String(error) }).where(eq(emailLog.id, logId));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, claimed.due.length) }, worker));
  return { sent, recent: claimed.recent };
}
