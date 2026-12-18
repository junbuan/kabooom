import nodemailer from 'nodemailer';
import type { Mailer } from './mailer';

export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
  /** The From line, for example `Kabooom <kaboom.app.mail@gmail.com>`. */
  from: string;
}

/**
 * Sends through any SMTP server: a Gmail account with an app password today, a domain's provider later.
 * `createTransport` can be replaced in tests.
 */
export function createSmtpMailer(config: SmtpConfig, createTransport: typeof nodemailer.createTransport = nodemailer.createTransport): Mailer {
  const transport = createTransport({
    host: config.host,
    port: config.port,
    // Port 465 speaks TLS from the first byte; other ports upgrade after connecting.
    secure: config.port === 465,
    auth: { user: config.user, pass: config.pass },
    // A few reused connections: enough to send a batch of invitations without tripping Gmail's limits.
    pool: true,
    maxConnections: 3,
    // A slow or silent mail server gives up in seconds rather than nodemailer's default of minutes, so a send
    // never holds up a page or the daily job for long.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return {
    kind: 'smtp',
    async send(message) {
      await transport.sendMail({ from: config.from, ...message });
    },
  };
}
