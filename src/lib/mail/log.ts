import { and, count, eq, gte } from 'drizzle-orm';
import type { Db } from '../db/client';
import { emailLog } from '../db/schema';

export type EmailKind = 'signin_code' | 'invite' | 'reminder';

/** Notes one attempt to send an email, whether it worked or not. */
export async function recordEmail(
  db: Db,
  entry: {
    kind: EmailKind;
    toEmail: string;
    sentBy?: string | null;
    /** For invitations: which invitation the email was for. */
    participantId?: string | null;
    status: 'sent' | 'failed';
    error?: string | null;
  },
): Promise<void> {
  await db.insert(emailLog).values({
    kind: entry.kind,
    toEmail: entry.toEmail,
    sentBy: entry.sentBy ?? null,
    participantId: entry.participantId ?? null,
    status: entry.status,
    error: entry.error ?? null,
  });
}

/** How many emails of one kind actually went to an address since a moment. Failed attempts don't count. */
export async function countSentEmails(db: Db, query: { kind: EmailKind; toEmail: string; since: Date }): Promise<number> {
  const [row] = await db
    .select({ sent: count() })
    .from(emailLog)
    .where(and(eq(emailLog.kind, query.kind), eq(emailLog.toEmail, query.toEmail), eq(emailLog.status, 'sent'), gte(emailLog.createdAt, query.since)));
  return row.sent;
}
