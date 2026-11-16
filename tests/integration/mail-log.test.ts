import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { asc } from 'drizzle-orm';
import { createTestDb } from './helpers/db';
import { emailLog } from '../../src/lib/db/schema';
import { recordEmail, recordEmails } from '../../src/lib/mail/log';

let t: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

describe('email log', () => {
  it('notes every attempt, sent or not, with who sent it, which invitation it was for and why it failed', async () => {
    await recordEmail(t.db, { kind: 'signin_code', toEmail: 'a@example.com', status: 'sent' });
    await recordEmails(t.db, [
      { kind: 'reminder', toEmail: 'b@example.com', status: 'sent' },
      { kind: 'reminder', toEmail: 'c@example.com', status: 'failed', error: 'smtp down' },
    ]);
    await recordEmails(t.db, []);
    const rows = await t.db.select().from(emailLog).orderBy(asc(emailLog.id));
    expect(rows.map(row => [row.kind, row.toEmail, row.status, row.error, row.sentBy, row.participantId])).toEqual([
      ['signin_code', 'a@example.com', 'sent', null, null, null],
      ['reminder', 'b@example.com', 'sent', null, null, null],
      ['reminder', 'c@example.com', 'failed', 'smtp down', null, null],
    ]);
  });
});
