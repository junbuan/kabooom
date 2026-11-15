// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/** The daily reminders endpoint (spec §6.4): only Vercel's cron job, with CRON_SECRET, may run it. */

const sendDueReminders = vi.fn();
vi.mock('../../src/lib/reminders', () => ({ sendDueReminders: (...args: unknown[]) => sendDueReminders(...args) }));
vi.mock('../../src/lib/db/client', async importOriginal => ({
  ...(await importOriginal<typeof import('../../src/lib/db/client')>()),
  getDb: () => ({}),
}));
vi.mock('../../src/lib/mail/mailer', () => ({ getMailer: () => ({ send: vi.fn() }) }));

const { GET } = await import('../../src/pages/api/cron/reminders');
const call = (authorization?: string) =>
  GET({ request: new Request('http://localhost:4329/api/cron/reminders', { headers: authorization ? { authorization } : {} }) } as never) as Promise<Response>;

beforeEach(() => {
  process.env.CRON_SECRET = 'test-secret';
  process.env.BETTER_AUTH_URL = 'http://localhost:4329';
  sendDueReminders.mockReset();
});
afterEach(() => {
  delete process.env.CRON_SECRET;
  delete process.env.BETTER_AUTH_URL;
});

describe('GET /api/cron/reminders', () => {
  it('refuses a missing or wrong secret without touching the database', async () => {
    expect((await call()).status).toBe(401);
    expect((await call('Bearer nope')).status).toBe(401);
    expect(sendDueReminders).not.toHaveBeenCalled();
  });

  it('refuses everyone when no secret is set', async () => {
    delete process.env.CRON_SECRET;
    expect((await call('Bearer ')).status).toBe(401);
    expect(sendDueReminders).not.toHaveBeenCalled();
  });

  it('tries once more when the sleeping database is still waking up', async () => {
    sendDueReminders
      .mockRejectedValueOnce(new Error('Connection terminated unexpectedly'))
      .mockResolvedValueOnce({ emails: 2, shares: 3 });
    const response = await call('Bearer test-secret');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ emails: 2, shares: 3 });
    expect(sendDueReminders).toHaveBeenCalledTimes(2);
  });
});
