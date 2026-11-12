import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb } from './helpers/db';
import { user, session, rateLimit, emailLog } from '../../src/lib/db/schema';

let t: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const aina = { id: 'u1', name: 'Aina', email: 'aina@example.com', updatedAt: new Date() };

describe('migrations', () => {
  it('create every table', async () => {
    const { rows } = await t.pool.query("select table_name from information_schema.tables where table_schema = 'public' order by 1");
    expect(rows.map(r => r.table_name)).toEqual(expect.arrayContaining(['account', 'email_log', 'rate_limit', 'session', 'user', 'verification']));
  });
  it('keep each email address to one account', async () => {
    await t.db.insert(user).values(aina);
    await expect(t.db.insert(user).values({ ...aina, id: 'u2' })).rejects.toMatchObject({ cause: { code: '23505' } });
  });
  it('remove a user\'s sessions with the user', async () => {
    await t.db.insert(user).values({ ...aina, id: 'u3', email: 'sam@example.com' });
    await t.db.insert(session).values({ id: 's1', token: 't1', userId: 'u3', expiresAt: new Date(), updatedAt: new Date() });
    await t.db.delete(user).where(eq(user.id, 'u3'));
    expect(await t.db.select().from(session)).toHaveLength(0);
  });
  it('store a millisecond timestamp in rate_limit', async () => {
    await t.db.insert(rateLimit).values({ id: 'r1', key: 'k', count: 1, lastRequest: 1794500753631 });
    expect((await t.db.select().from(rateLimit))[0].lastRequest).toBe(1794500753631);
  });
  it('number and date each email_log row', async () => {
    const [row] = await t.db.insert(emailLog).values({ kind: 'signin_code', toEmail: 'a@example.com', status: 'sent' }).returning();
    expect(row.id).toBeGreaterThan(0);
    expect(row.createdAt).toBeInstanceOf(Date);
    expect(row.sentBy).toBeNull();
  });
});
