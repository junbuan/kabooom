import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAuth, type AuthConfig } from '../../../src/lib/auth';
import { handleAuthRequest } from '../../../src/lib/auth/handle';
import { createCaptureMailer, readCaptured } from '../../../src/lib/mail/capture';
import type { Mailer } from '../../../src/lib/mail/mailer';
import { createTestDb } from './db';

const BASE_URL = 'http://localhost:4329';

/**
 * The sign-in system on a database of its own, with emails captured to a temp folder.
 * Requests go through the same wrapper the site uses.
 */
export async function createTestAuth(opts: { mailer?: Mailer; google?: AuthConfig['google']; otherAddresses?: string[] } = {}) {
  const testDb = await createTestDb();
  const mailDir = mkdtempSync(join(tmpdir(), 'kabooom-auth-mail-'));
  const auth = createAuth({
    db: testDb.db,
    mailer: opts.mailer ?? createCaptureMailer(mailDir),
    config: { baseURL: BASE_URL, secret: 'k9Zr2pQ7wX4eT6uY8iO0aS3dF5gH1jL2', google: opts.google, otherAddresses: opts.otherAddresses },
  });

  return {
    auth,
    db: testDb.db,
    pool: testDb.pool,
    mailDir,
    /** A JSON POST to a sign-in endpoint, e.g. `/sign-in/email-otp`. */
    request(path: string, body?: unknown, init: { cookie?: string; ip?: string; origin?: string } = {}): Promise<Response> {
      const headers: Record<string, string> = {
        'content-type': 'application/json',
        origin: init.origin ?? BASE_URL,
        'x-forwarded-for': init.ip ?? '203.0.113.7',
      };
      if (init.cookie) headers.cookie = init.cookie;
      return handleAuthRequest(
        { auth, db: testDb.db },
        new Request(`${BASE_URL}/api/auth${path}`, { method: 'POST', headers, body: JSON.stringify(body ?? {}) }),
      );
    },
    /** Opens a sign-in address in the browser, e.g. where Google sends someone back to. */
    open(path: string, init: { cookie?: string } = {}): Promise<Response> {
      const headers: Record<string, string> = { 'x-forwarded-for': '203.0.113.7' };
      if (init.cookie) headers.cookie = init.cookie;
      return handleAuthRequest({ auth, db: testDb.db }, new Request(`${BASE_URL}/api/auth${path}`, { headers }));
    },
    /** The newest sign-in code emailed to an address. */
    async codeFor(email: string): Promise<string> {
      const mail = (await readCaptured(mailDir)).filter(m => m.to === email.toLowerCase()).at(-1);
      const code = mail?.subject.match(/^(\d{6}) /)?.[1];
      if (!code) throw new Error(`No sign-in code was captured for ${email}`);
      return code;
    },
    /** Moves every logged email back in time, so the sending limits see it as older. */
    async ageEmailLog(interval: string): Promise<void> {
      await testDb.pool.query('update email_log set created_at = created_at - $1::interval', [interval]);
    },
    cleanup: () => testDb.drop(),
  };
}
