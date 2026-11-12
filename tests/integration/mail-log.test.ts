import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestDb } from './helpers/db';
import { recordEmail, countSentEmails } from '../../src/lib/mail/log';

let t: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

describe('email log', () => {
  it('counts only sent emails of that kind to that address since the given time', async () => {
    const to = 'a@example.com';
    await recordEmail(t.db, { kind: 'signin_code', toEmail: to, status: 'sent' });
    await recordEmail(t.db, { kind: 'signin_code', toEmail: to, status: 'failed', error: 'smtp down' });
    await recordEmail(t.db, { kind: 'invite', toEmail: to, status: 'sent' });
    await recordEmail(t.db, { kind: 'signin_code', toEmail: 'b@example.com', status: 'sent' });
    await t.pool.query("insert into email_log (kind, to_email, status, created_at) values ('signin_code', $1, 'sent', now() - interval '2 hours')", [to]);

    const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
    expect(await countSentEmails(t.db, { kind: 'signin_code', toEmail: to, since: hourAgo })).toBe(1);
    expect(await countSentEmails(t.db, { kind: 'signin_code', toEmail: to, since: new Date(0) })).toBe(2);
  });
});
