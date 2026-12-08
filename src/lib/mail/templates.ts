import { eventWhenText, type EventWhen } from '../datetime';
import { formatAmount } from '../money';

/**
 * Every email Kaboom sends. Each has a plain-text part and an HTML part that say the same thing.
 * The HTML uses inline styles and loads nothing remote, which keeps it out of spam folders.
 */
export interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

/** Anything placed into HTML goes through here first, so it is always shown as text. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);
}

const wrap = (inner: string) =>
  `<div style="margin:0;padding:32px 16px;background:#FDF7EA;color:#3C3C2A;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">` +
  `<div style="max-width:440px;margin:0 auto;padding:28px;border-radius:20px;background:#F5EBDC;">` +
  `<p style="margin:0 0 18px;font-size:22px;font-weight:700;color:#90623C;">Kaboom</p>${inner}</div></div>`;

export function signInCodeEmail(input: { code: string }): EmailContent {
  const code = escapeHtml(input.code);
  return {
    subject: `${input.code} is your Kaboom sign-in code`,
    text: `Your Kaboom sign-in code is ${input.code}\n\nIt expires in 10 minutes.\n\nIf you didn't ask for this, you can ignore this email.\n`,
    html: wrap(
      `<p style="margin:0 0 10px;font-size:16px;">Your Kaboom sign-in code is</p>` +
      `<p style="margin:0 0 18px;font-size:34px;font-weight:700;letter-spacing:8px;font-family:ui-monospace,Menlo,Consolas,monospace;">${code}</p>` +
      `<p style="margin:0 0 10px;font-size:15px;">It expires in 10 minutes.</p>` +
      `<p style="margin:0;font-size:14px;color:#68665A;">If you didn't ask for this, you can ignore this email.</p>`,
    ),
  };
}

/**
 * The invitation an organiser sends (Phase 1 §9). The category isn't shown yet, so it isn't mentioned. While
 * the date is being voted on, it reads "Date to be decided" (spec §6.3).
 */
export function inviteEmail(input: { hostName: string; title: string; when: EventWhen; place: string; link: string; dateVoteOpen?: boolean }): EmailContent {
  const when = `${eventWhenText({ ...input.when, dateVoteOpen: input.dateVoteOpen })} · ${input.place}`;
  return {
    subject: `${input.hostName} invited you to ${input.title}`,
    text:
      `${input.hostName} invited you to ${input.title} on Kaboom.\n\n${when}\n\n` +
      `View invitation: ${input.link}\n\nIf you weren't expecting this, you can ignore this email.\n`,
    html: wrap(
      `<p style="margin:0 0 10px;font-size:18px;"><strong>${escapeHtml(input.hostName)}</strong> invited you to <strong>${escapeHtml(input.title)}</strong>.</p>` +
      `<p style="margin:0 0 20px;font-size:15px;color:#4A4936;">${escapeHtml(when)}</p>` +
      `<p style="margin:0 0 20px;"><a href="${escapeHtml(input.link)}" style="display:inline-block;padding:12px 20px;border-radius:12px;background:#364224;color:#FDF7EA;font-size:15px;font-weight:600;text-decoration:none;">View invitation</a></p>` +
      `<p style="margin:0;font-size:14px;color:#68665A;">If you weren't expecting this, you can ignore this email.</p>`,
    ),
  };
}

/** One share in a reminder: what's owed, to whom, for which bill, and how to pay them ('' when not set). */
export interface ReminderLine { amountSen: number; payerName: string; billDescription: string; eventTitle: string; link: string; payDetails: string }

/**
 * A reminder about money someone owes (spec §6.4): one line per share, each with its bill's link and the payer's
 * "How to pay me". The daily email ends with how to turn these reminders off. One a friend sent with Remind
 * says who sent it instead: turning reminders off doesn't stop those.
 */
export function reminderEmail(input: { lines: ReminderLine[]; accountLink?: string; remindedBy?: string }): EmailContent {
  const total = input.lines.reduce((sum, line) => sum + line.amountSen, 0);
  const intro = input.remindedBy ? `${input.remindedBy} sent you a reminder.` : "Here's what you still owe on Kaboom.";
  const owed = (line: ReminderLine) => `${formatAmount(line.amountSen)} to ${line.payerName} for ${line.billDescription} (${line.eventTitle})`;
  const howToPay = (line: ReminderLine) => (line.payDetails ? `How to pay ${line.payerName}: ${line.payDetails}` : '');
  const ending = input.accountLink ? `Turn these reminders off on your Account page: ${input.accountLink}` : '';
  const blocks = input.lines.map(line => [owed(line), line.link, howToPay(line)].filter(Boolean).join('\n'));
  return {
    subject: `Reminder: you owe ${formatAmount(total)} on Kaboom`,
    text: `${[intro, ...blocks, ending].filter(Boolean).join('\n\n')}\n`,
    html: wrap(
      `<p style="margin:0 0 18px;font-size:16px;">${escapeHtml(intro)}</p>` +
      input.lines.map(line =>
        `<p style="margin:0 0 16px;font-size:15px;"><strong>${escapeHtml(owed(line))}</strong><br>` +
        `<a href="${escapeHtml(line.link)}" style="color:#90623C;">View bill</a>` +
        (line.payDetails ? `<br>${escapeHtml(howToPay(line)).replace(/\n/g, '<br>')}` : '') +
        `</p>`).join('') +
      (input.accountLink
        ? `<p style="margin:0;font-size:14px;color:#68665A;">Turn these reminders off on your <a href="${escapeHtml(input.accountLink)}" style="color:#68665A;">Account page</a>.</p>`
        : ''),
    ),
  };
}

/**
 * A note that something changed or is waiting (review #1): what happened, a few lines about it, and one button. It ends with
 * how to turn these emails off, unless it is one a friend sent on purpose (`accountLink` left out).
 */
export function noticeEmail(input: { subject: string; headline: string; lines: string[]; link: string; linkLabel: string; accountLink?: string }): EmailContent {
  const ending = input.accountLink ? `Turn these emails off on your Account page: ${input.accountLink}` : '';
  return {
    subject: input.subject,
    text: `${[input.headline, ...input.lines, `${input.linkLabel}: ${input.link}`, ending].filter(Boolean).join('\n\n')}\n`,
    html: wrap(
      `<p style="margin:0 0 12px;font-size:18px;"><strong>${escapeHtml(input.headline)}</strong></p>` +
      input.lines.map(line => `<p style="margin:0 0 12px;font-size:15px;color:#4A4936;">${escapeHtml(line).replace(/\n/g, '<br>')}</p>`).join('') +
      `<p style="margin:8px 0 20px;"><a href="${escapeHtml(input.link)}" style="display:inline-block;padding:12px 20px;border-radius:12px;background:#364224;color:#FDF7EA;font-size:15px;font-weight:600;text-decoration:none;">${escapeHtml(input.linkLabel)}</a></p>` +
      (input.accountLink
        ? `<p style="margin:0;font-size:14px;color:#68665A;">Turn these emails off on your <a href="${escapeHtml(input.accountLink)}" style="color:#68665A;">Account page</a>.</p>`
        : ''),
    ),
  };
}
