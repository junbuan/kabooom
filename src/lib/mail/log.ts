import type { Db } from '../db/client';
import { emailLog } from '../db/schema';

/**
 * `notice` is a change someone should know about (src/lib/notify.ts); `nudge` is a friend asking for a meal (src/lib/reminders.ts);
 * `event_reminder` is the email the day before an event (src/lib/event-reminders.ts); `vote_nudge` is the organiser asking someone to
 * tick the dates that work for them (src/lib/vote-nudge.ts); `answer_by_nudge` is the one email before an event's answer-by date to
 * someone who hasn't answered (src/lib/answer-by.ts).
 */
export type EmailKind = 'signin_code' | 'invite' | 'reminder' | 'notice' | 'nudge' | 'event_reminder' | 'vote_nudge' | 'answer_by_nudge';

export interface EmailAttempt {
  kind: EmailKind;
  toEmail: string;
  sentBy?: string | null;
  /** For invitations: which invitation the email was for. For a nudge, who was nudged. For an event reminder, whose reminder it was. */
  participantId?: string | null;
  /** For a nudge: which bill. */
  billId?: string | null;
  status: 'pending' | 'sent' | 'failed';
  error?: string | null;
}

/** Notes one attempt to send an email, whether it worked or not. */
export async function recordEmail(db: Db, entry: EmailAttempt): Promise<void> {
  await recordEmails(db, [entry]);
}

/** Notes several attempts in one insert. */
export async function recordEmails(db: Db, entries: EmailAttempt[]): Promise<void> {
  if (entries.length === 0) return;
  await db.insert(emailLog).values(entries.map(entry => ({
    kind: entry.kind,
    toEmail: entry.toEmail,
    sentBy: entry.sentBy ?? null,
    participantId: entry.participantId ?? null,
    billId: entry.billId ?? null,
    status: entry.status,
    error: entry.error ?? null,
  })));
}
