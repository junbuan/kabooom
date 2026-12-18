import { env } from '../env';
import { createCaptureMailer } from './capture';
import { createSmtpMailer } from './smtp';

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/** The one way Kabooom sends email. Rules that send receive a Mailer as an argument. */
export interface Mailer {
  readonly kind: 'smtp' | 'capture';
  send(message: MailMessage): Promise<void>;
}

const SMTP_SETTINGS = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM'] as const;

/**
 * Chooses the transport from settings. Capturing is for development and tests only, so it is refused
 * on Vercel; with no transport configured this fails loudly rather than silently dropping email.
 */
export function selectMailer(vars: Record<string, string | undefined>): Mailer {
  const captureDir = vars.MAIL_CAPTURE_DIR;
  if (captureDir) {
    if (vars.VERCEL) throw new Error('MAIL_CAPTURE_DIR is not allowed on Vercel');
    return createCaptureMailer(captureDir);
  }
  const missing = SMTP_SETTINGS.filter(name => !vars[name]);
  if (missing.length) throw new Error(`Email is not configured. Missing: ${missing.join(', ')}`);
  const port = Number(vars.SMTP_PORT);
  if (!Number.isInteger(port) || port <= 0) throw new Error(`SMTP_PORT must be a number, got "${vars.SMTP_PORT}"`);
  return createSmtpMailer({ host: vars.SMTP_HOST!, port, user: vars.SMTP_USER!, pass: vars.SMTP_PASS!, from: vars.MAIL_FROM! });
}

let shared: Mailer | undefined;

/** The app's mailer, chosen on first use from the environment. */
export function getMailer(): Mailer {
  shared ??= selectMailer(Object.fromEntries(['MAIL_CAPTURE_DIR', 'VERCEL', ...SMTP_SETTINGS].map(name => [name, env(name)])));
  return shared;
}
