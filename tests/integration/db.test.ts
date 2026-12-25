import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb } from './helpers/db';
import { createDb } from '../../src/lib/db/client';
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

/**
 * Vercel pauses a server between visits, and a paused server can't close the connections it has finished with: they would stay open on
 * the database, which allows only so many. So the server asks to be kept awake until they have closed.
 */
describe('idle connections', () => {
  // Where Vercel puts the request that is being answered.
  const REQUEST = Symbol.for('@vercel/request-context');
  const askedToWait: Promise<unknown>[] = [];
  const answering = () => {
    (globalThis as Record<symbol, unknown>)[REQUEST] = { get: () => ({ waitUntil: (work: Promise<unknown>) => askedToWait.push(work) }) };
    const { pool } = createDb(t.url);
    // Half a minute, in short.
    pool.options.idleTimeoutMillis = 50;
    return pool;
  };
  afterEach(() => {
    vi.unstubAllEnvs();
    askedToWait.length = 0;
    delete (globalThis as Record<symbol, unknown>)[REQUEST];
  });

  it('keep the server awake on Vercel until they have closed', async () => {
    vi.stubEnv('VERCEL_URL', 'kabooom.example');
    vi.stubEnv('VERCEL_REGION', 'sin1');
    const pool = answering();
    await pool.query('select 1');
    expect(pool.totalCount).toBe(1);
    expect(askedToWait).toHaveLength(1);
    await askedToWait[0];
    expect(pool.totalCount).toBe(0);
    await pool.end();
  });
  it('hold nothing up anywhere else', async () => {
    const pool = answering();
    await pool.query('select 1');
    expect(askedToWait).toEqual([]);
    await pool.end();
  });
});
