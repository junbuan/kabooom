import { env } from '../env';
import { createCaptureMailer } from './capture';
import type { SmtpConfig } from './smtp';

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/** The one way Kabooom sends email. Rules that send receive a Mailer as an argument. */
export interface Mailer {
  readonly kind: 'smtp' | 'capture' | 'none';
  send(message: MailMessage): Promise<void>;
}

const SMTP_SETTINGS = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM'] as const;

/** Sends through SMTP. The library for it is loaded by the first email, so a visit that sends nothing doesn't wait for it. */
function smtpMailer(config: SmtpConfig): Mailer {
  let opened: Promise<Mailer> | undefined;
  return {
    kind: 'smtp',
    async send(message) {
      const opening = opened ??= import('./smtp').then(({ createSmtpMailer }) => createSmtpMailer(config));
      let mailer: Mailer;
      try {
        mailer = await opening;
      } catch (error) {
        // A load that failed isn't kept, or every email after it would fail too.
        if (opened === opening) opened = undefined;
        throw error;
      }
      await mailer.send(message);
    },
  };
}

/**
 * Chooses the transport from settings. Capturing is for development and tests only, so it is refused
 * on Vercel; with no transport configured this fails loudly rather than silently dropping email.
 *
 * A preview is the exception. It shares the live database, so leaving its password out is the way to keep it from
 * emailing anyone's friends. Its pages open all the same, and each send fails and says why.
 */
export function selectMailer(vars: Record<string, string | undefined>): Mailer {
  const captureDir = vars.MAIL_CAPTURE_DIR;
  if (captureDir) {
    if (vars.VERCEL) throw new Error('MAIL_CAPTURE_DIR is not allowed on Vercel');
    return createCaptureMailer(captureDir);
  }
  const missing = SMTP_SETTINGS.filter(name => !vars[name]);
  if (missing.length && vars.VERCEL_ENV === 'preview') {
    const reason = `This preview sends no email. Missing: ${missing.join(', ')}`;
    return { kind: 'none', send: async () => { throw new Error(reason); } };
  }
  if (missing.length) throw new Error(`Email is not configured. Missing: ${missing.join(', ')}`);
  const port = Number(vars.SMTP_PORT);
  if (!Number.isInteger(port) || port <= 0) throw new Error(`SMTP_PORT must be a number, got "${vars.SMTP_PORT}"`);
  return smtpMailer({ host: vars.SMTP_HOST!, port, user: vars.SMTP_USER!, pass: vars.SMTP_PASS!, from: vars.MAIL_FROM! });
}

let shared: Mailer | undefined;

/** The app's mailer, chosen on first use from the environment. */
export function getMailer(): Mailer {
  shared ??= selectMailer(Object.fromEntries(['MAIL_CAPTURE_DIR', 'VERCEL', 'VERCEL_ENV', ...SMTP_SETTINGS].map(name => [name, env(name)])));
  return shared;
}
