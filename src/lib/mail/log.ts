import type { Db } from '../db/client';
import { emailLog } from '../db/schema';

export type EmailKind = 'signin_code' | 'invite' | 'reminder';

export interface EmailAttempt {
  kind: EmailKind;
  toEmail: string;
  sentBy?: string | null;
  /** For invitations: which invitation the email was for. */
  participantId?: string | null;
  status: 'sent' | 'failed';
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
    status: entry.status,
    error: entry.error ?? null,
  })));
}
