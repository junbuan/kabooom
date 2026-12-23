// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/** The daily reminders endpoint (spec §6.4): only Vercel's cron job, with CRON_SECRET, may run it. */

const sendDueReminders = vi.fn();
const sendEventReminders = vi.fn();
const removeDeclinedAfterDate = vi.fn();
const sendAnswerByNudges = vi.fn();
vi.mock('../../src/lib/answer-by', () => ({ sendAnswerByNudges: (...args: unknown[]) => sendAnswerByNudges(...args) }));
vi.mock('../../src/lib/reminders', () => ({ sendDueReminders: (...args: unknown[]) => sendDueReminders(...args) }));
vi.mock('../../src/lib/event-reminders', () => ({ sendEventReminders: (...args: unknown[]) => sendEventReminders(...args) }));
vi.mock('../../src/lib/membership', () => ({ removeDeclinedAfterDate: (...args: unknown[]) => removeDeclinedAfterDate(...args) }));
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
  sendEventReminders.mockReset().mockResolvedValue({ emails: 0, events: 0 });
  removeDeclinedAfterDate.mockReset().mockResolvedValue({ removed: 0 });
  sendAnswerByNudges.mockReset().mockResolvedValue({ emails: 0, events: 0 });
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
    expect(await response.json()).toEqual({ emails: 2, shares: 3, removed: 0, eventEmails: 0, eventsReminded: 0, answerByEmails: 0 });
    expect(sendDueReminders).toHaveBeenCalledTimes(2);
  });

  it("also takes people who can't go off events whose day has come, and says how many", async () => {
    sendDueReminders.mockResolvedValue({ emails: 0, shares: 0 });
    removeDeclinedAfterDate.mockResolvedValue({ removed: 3 });
    const response = await call('Bearer test-secret');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ emails: 0, shares: 0, removed: 3, eventEmails: 0, eventsReminded: 0, answerByEmails: 0 });
  });

  it("also emails everyone going to tomorrow's events, and says how many", async () => {
    sendDueReminders.mockResolvedValue({ emails: 0, shares: 0 });
    sendEventReminders.mockResolvedValue({ emails: 7, events: 2 });
    const response = await call('Bearer test-secret');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ emails: 0, shares: 0, removed: 0, eventEmails: 7, eventsReminded: 2, answerByEmails: 0 });
  });

  it('also nudges those who have not answered before an answer-by date, and says how many', async () => {
    sendDueReminders.mockResolvedValue({ emails: 0, shares: 0 });
    sendAnswerByNudges.mockResolvedValue({ emails: 4, events: 1 });
    const response = await call('Bearer test-secret');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ emails: 0, shares: 0, removed: 0, eventEmails: 0, eventsReminded: 0, answerByEmails: 4 });
  });

  it('writes down every part that failed, not only the one the run fails with', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    sendDueReminders.mockRejectedValue(new Error('mail is down'));
    removeDeclinedAfterDate.mockRejectedValue(new Error('db is down'));
    await expect(call('Bearer test-secret')).rejects.toThrow('mail is down');
    const lines = logged.mock.calls.map(([what, error]) => [what, (error as Error).message]);
    logged.mockRestore();
    expect(lines).toEqual([
      ['The daily job could not send the payment reminders:', 'mail is down'],
      ["The daily job could not take off the people who can't go:", 'db is down'],
    ]);
  });

  it('still runs each part when another fails, then fails so the run is seen', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    sendDueReminders.mockRejectedValue(new Error('mail is down'));
    await expect(call('Bearer test-secret')).rejects.toThrow('mail is down');
    expect(removeDeclinedAfterDate).toHaveBeenCalledTimes(1);
    expect(sendEventReminders).toHaveBeenCalledTimes(1);

    sendDueReminders.mockReset().mockResolvedValue({ emails: 1, shares: 1 });
    sendEventReminders.mockReset().mockRejectedValue(new Error('events are down'));
    await expect(call('Bearer test-secret')).rejects.toThrow('events are down');
    expect(sendDueReminders).toHaveBeenCalledTimes(1);
    expect(removeDeclinedAfterDate).toHaveBeenCalledTimes(2);
    sendEventReminders.mockReset().mockResolvedValue({ emails: 0, events: 0 });

    sendDueReminders.mockReset().mockResolvedValue({ emails: 1, shares: 1 });
    removeDeclinedAfterDate.mockReset().mockRejectedValue(new Error('db is down'));
    await expect(call('Bearer test-secret')).rejects.toThrow('db is down');
    expect(sendDueReminders).toHaveBeenCalledTimes(1);
    removeDeclinedAfterDate.mockReset().mockResolvedValue({ removed: 0 });

    sendAnswerByNudges.mockReset().mockRejectedValue(new Error('nudges are down'));
    await expect(call('Bearer test-secret')).rejects.toThrow('nudges are down');
    expect(sendEventReminders).toHaveBeenCalled();
    logged.mockRestore();
  });
});
