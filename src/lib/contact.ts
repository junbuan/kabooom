import { env } from './env';

/**
 * How people reach Jun: the Contact page, and the privacy notice's "contact Jun". It is `CONTACT_EMAIL` when that is set, and otherwise
 * the address Kabooom sends its emails from (`MAIL_FROM`, "Kabooom <me@example.com>"), since a reply to any of its emails goes there anyway.
 */

const ADDRESS = /^[^\s@<>"(),;:]+@[^\s@<>"(),;:]+\.[^\s@<>"(),;:]+$/;

/** The address in `Name <me@example.com>` or `me@example.com`; null when there isn't a usable one. */
export function addressIn(text: string | undefined): string | null {
  if (!text) return null;
  const inBrackets = /<([^<>]+)>/.exec(text);
  const candidate = (inBrackets ? inBrackets[1] : text).trim();
  return ADDRESS.test(candidate) ? candidate : null;
}

/** The address to write to, or null when this copy of Kabooom has none set up. */
export function contactAddress(vars: Record<string, string | undefined> = { CONTACT_EMAIL: env('CONTACT_EMAIL'), MAIL_FROM: env('MAIL_FROM') }): string | null {
  return addressIn(vars.CONTACT_EMAIL) ?? addressIn(vars.MAIL_FROM);
}

/** What a mail to Jun starts as, for a problem: asks for what helps to fix it, and for nothing secret. */
const REPORT_BODY = [
  'What I was trying to do:',
  '',
  'What I expected:',
  '',
  'What happened instead:',
  '',
  'The page it happened on (its address):',
  '',
  '(Please do not put a password or a sign-in code in this email.)',
].join('\n');

/** A link that opens a new email to `address`, about a problem, with those questions ready to answer. */
export function reportLink(address: string): string {
  return `mailto:${address}?subject=${encodeURIComponent('Kabooom: a problem')}&body=${encodeURIComponent(REPORT_BODY)}`;
}

/** A link that opens a new email to `address` with just a subject. */
export function mailLink(address: string, subject: string): string {
  return `mailto:${address}?subject=${encodeURIComponent(subject)}`;
}
