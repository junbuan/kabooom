import { eventWhenText, type EventWhen } from '../datetime';
import { formatAmount } from '../money';

/**
 * Every email Kabooom sends. Each has a plain-text part and an HTML part that say the same thing.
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
  `<p style="margin:0 0 18px;font-size:22px;font-weight:700;color:#90623C;">Kabooom</p>${inner}</div></div>`;

export function signInCodeEmail(input: { code: string }): EmailContent {
  const code = escapeHtml(input.code);
  return {
    subject: `${input.code} is your Kabooom sign-in code`,
    text: `Your Kabooom sign-in code is ${input.code}\n\nIt expires in 10 minutes.\n\nIf you didn't ask for this, you can ignore this email.\n`,
    html: wrap(
      `<p style="margin:0 0 10px;font-size:16px;">Your Kabooom sign-in code is</p>` +
      `<p style="margin:0 0 18px;font-size:34px;font-weight:700;letter-spacing:8px;font-family:ui-monospace,Menlo,Consolas,monospace;">${code}</p>` +
      `<p style="margin:0 0 10px;font-size:15px;">It expires in 10 minutes.</p>` +
      `<p style="margin:0;font-size:14px;color:#68665A;">If you didn't ask for this, you can ignore this email.</p>`,
    ),
  };
}

/**
 * The invitation an organiser sends (Phase 1 §9). The category isn't shown yet, so it isn't mentioned. While
 * the date is being voted on, it reads "Date to be decided" (spec §6.3). Under the English is the same invitation in Bahasa
 * Malaysia, for a friend or a parent who reads it more easily; the rest of Kabooom is in English, so that is all there is of it.
 */
export function inviteEmail(input: { hostName: string; title: string; when: EventWhen; place: string; link: string; dateVoteOpen?: boolean }): EmailContent {
  const when = `${eventWhenText({ ...input.when, dateVoteOpen: input.dateVoteOpen })} · ${input.place}`;
  return {
    subject: `${input.hostName} invited you to ${input.title}`,
    text:
      `${input.hostName} invited you to ${input.title} on Kabooom.\n\n${when}\n\n` +
      `View invitation: ${input.link}\n\nIf you weren't expecting this, you can ignore this email.\n\n` +
      `---\n\n${input.hostName} menjemput anda ke ${input.title} di Kabooom.\n\n${when}\n\n` +
      `Lihat jemputan: ${input.link}\n\nJika anda tidak menjangkakan e-mel ini, anda boleh mengabaikannya.\n`,
    html: wrap(
      `<p style="margin:0 0 10px;font-size:18px;"><strong>${escapeHtml(input.hostName)}</strong> invited you to <strong>${escapeHtml(input.title)}</strong>.</p>` +
      `<p style="margin:0 0 20px;font-size:15px;color:#4A4936;">${escapeHtml(when)}</p>` +
      `<p style="margin:0 0 20px;"><a href="${escapeHtml(input.link)}" style="display:inline-block;padding:12px 20px;border-radius:12px;background:#364224;color:#FDF7EA;font-size:15px;font-weight:600;text-decoration:none;">View invitation</a></p>` +
      `<p style="margin:0 0 20px;font-size:14px;color:#68665A;">If you weren't expecting this, you can ignore this email.</p>` +
      `<hr style="border:0;border-top:1px solid #E3DCC8;margin:0 0 20px;">` +
      `<p lang="ms" style="margin:0 0 10px;font-size:16px;"><strong>${escapeHtml(input.hostName)}</strong> menjemput anda ke <strong>${escapeHtml(input.title)}</strong> di Kabooom.</p>` +
      `<p lang="ms" style="margin:0 0 10px;font-size:15px;color:#4A4936;">${escapeHtml(when)}</p>` +
      `<p lang="ms" style="margin:0 0 10px;font-size:15px;"><a href="${escapeHtml(input.link)}" style="color:#90623C;">Lihat jemputan</a></p>` +
      `<p lang="ms" style="margin:0;font-size:14px;color:#68665A;">Jika anda tidak menjangkakan e-mel ini, anda boleh mengabaikannya.</p>`,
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
  const intro = input.remindedBy ? `${input.remindedBy} sent you a reminder.` : "Here's what you still owe on Kabooom.";
  const owed = (line: ReminderLine) => `${formatAmount(line.amountSen)} to ${line.payerName} for ${line.billDescription} (${line.eventTitle})`;
  const howToPay = (line: ReminderLine) => (line.payDetails ? `How to pay ${line.payerName}: ${line.payDetails}` : '');
  const ending = input.accountLink ? `Turn these reminders off on your Account page: ${input.accountLink}` : '';
  const blocks = input.lines.map(line => [owed(line), line.link, howToPay(line)].filter(Boolean).join('\n'));
  return {
    subject: `Reminder: you owe ${formatAmount(total)} on Kabooom`,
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
 * The line offering to mute just this one event, for news a muted event no longer sends (a date picked, a change, an update, the
 * nudge to tick dates, the day before). `link` opens the event page at its Mute button: opening it mutes nothing, since mail scanners
 * and some browsers open links before anyone taps them. '' without a link.
 */
function muteLine(link: string | undefined): { text: string; html: string } {
  if (!link) return { text: '', html: '' };
  return {
    text: `Mute this event to stop its emails: ${link}`,
    html: `<p style="margin:0 0 8px;font-size:14px;color:#68665A;"><a href="${escapeHtml(link)}" style="color:#68665A;">Mute this event</a> to stop its emails.</p>`,
  };
}

/**
 * A note that something changed or is waiting (review #1): what happened, a few lines about it, and one button. It ends with
 * how to mute this event, for news muting would silence (`muteLink`), and how to turn these emails off, unless it is one a
 * friend sent on purpose (`accountLink` left out).
 */
export function noticeEmail(input: { subject: string; headline: string; lines: string[]; link: string; linkLabel: string; accountLink?: string; muteLink?: string }): EmailContent {
  const ending = input.accountLink ? `Turn these emails off on your Account page: ${input.accountLink}` : '';
  const mute = muteLine(input.muteLink);
  return {
    subject: input.subject,
    text: `${[input.headline, ...input.lines, `${input.linkLabel}: ${input.link}`, mute.text, ending].filter(Boolean).join('\n\n')}\n`,
    html: wrap(
      `<p style="margin:0 0 12px;font-size:18px;"><strong>${escapeHtml(input.headline)}</strong></p>` +
      input.lines.map(line => `<p style="margin:0 0 12px;font-size:15px;color:#4A4936;">${escapeHtml(line).replace(/\n/g, '<br>')}</p>`).join('') +
      `<p style="margin:8px 0 20px;"><a href="${escapeHtml(input.link)}" style="display:inline-block;padding:12px 20px;border-radius:12px;background:#364224;color:#FDF7EA;font-size:15px;font-weight:600;text-decoration:none;">${escapeHtml(input.linkLabel)}</a></p>` +
      mute.html +
      (input.accountLink
        ? `<p style="margin:0;font-size:14px;color:#68665A;">Turn these emails off on your <a href="${escapeHtml(input.accountLink)}" style="color:#68665A;">Account page</a>.</p>`
        : ''),
    ),
  };
}

/** What the email the day before an event says: when, where, the plan, who is going, and a link to the event. */
export interface EventReminderInput {
  title: string;
  /** How Kabooom writes the event's time: "Sat, 12 Dec · 7:00 PM". */
  when: string;
  place: string;
  mapLink: string;
  /** The plan, as the organiser wrote it; '' when there is none. Long ones are cut. */
  plan: string;
  /** The first few people going, and how many more there are. */
  going: string[];
  goingMore: number;
  /** The recipient's own answer: someone who said Maybe is asked to say if that changed. */
  answer: 'going' | 'maybe';
  link: string;
  accountLink?: string;
  /** The event page at its Mute button: muting stops this email. */
  muteLink?: string;
}

/** The most of a plan an email carries: the rest is on the event's page. */
export const REMINDER_PLAN_MAX = 500;

/** A plan cut at a whole word, with "…" where it ends, when it is longer than `max`. */
export function cutPlan(plan: string, max = REMINDER_PLAN_MAX): { text: string; cut: boolean } {
  const text = plan.replace(/\r\n?/g, '\n').trim();
  if (text.length <= max) return { text, cut: false };
  const head = text.slice(0, max);
  const space = head.lastIndexOf(' ');
  return { text: `${(space > max / 2 ? head.slice(0, space) : head).trimEnd()}…`, cut: true };
}

/**
 * The email the day before an event: "it's tomorrow, 7 PM, Haidilao SS15, 8 going". The map link and the event's link are in both
 * parts. It ends with how to turn these emails off.
 */
export function eventReminderEmail(input: EventReminderInput): EmailContent {
  const plan = cutPlan(input.plan);
  const goingCount = input.going.length + input.goingMore;
  const goingText = `${input.going.join(', ')}${input.goingMore > 0 ? ` and ${input.goingMore} more` : ''}`;
  const maybe = input.answer === 'maybe' ? "You answered Maybe. If your plans have changed, tell your friends:" : '';
  const ending = input.accountLink ? `Turn these emails off on your Account page: ${input.accountLink}` : '';
  const mute = muteLine(input.muteLink);
  const text = [
    `Tomorrow: ${input.title}`,
    `When: ${input.when}\nWhere: ${input.place}\nMap: ${input.mapLink}`,
    plan.text ? `Plan:\n${plan.text}${plan.cut ? `\n(The rest is on the event page.)` : ''}` : '',
    goingCount > 0 ? `Going (${goingCount}): ${goingText}` : '',
    maybe ? `${maybe} ${input.link}` : '',
    `View event: ${input.link}`,
    mute.text,
    ending,
  ].filter(Boolean).join('\n\n') + '\n';
  const row = (label: string, value: string) => `<p style="margin:0 0 6px;font-size:15px;"><strong>${label}</strong> ${value}</p>`;
  return {
    subject: `Tomorrow: ${input.title}`,
    text,
    html: wrap(
      `<p style="margin:0 0 6px;font-size:14px;color:#68665A;">It's tomorrow</p>` +
      `<p style="margin:0 0 16px;font-size:20px;"><strong>${escapeHtml(input.title)}</strong></p>` +
      row('When', escapeHtml(input.when)) +
      row('Where', `${escapeHtml(input.place)} · <a href="${escapeHtml(input.mapLink)}" style="color:#90623C;">Map</a>`) +
      (plan.text
        ? `<p style="margin:14px 0 6px;font-size:15px;"><strong>Plan</strong></p><p style="margin:0 0 10px;font-size:15px;color:#4A4936;">${escapeHtml(plan.text).replace(/\n/g, '<br>')}${plan.cut ? ' <span style="color:#68665A;">(The rest is on the event page.)</span>' : ''}</p>`
        : '') +
      (goingCount > 0 ? `<p style="margin:14px 0 6px;font-size:15px;"><strong>Going (${goingCount})</strong></p><p style="margin:0 0 14px;font-size:15px;color:#4A4936;">${escapeHtml(goingText)}</p>` : '') +
      (maybe ? `<p style="margin:0 0 12px;font-size:14px;color:#68665A;">${escapeHtml(maybe)}</p>` : '') +
      `<p style="margin:8px 0 20px;"><a href="${escapeHtml(input.link)}" style="display:inline-block;padding:12px 20px;border-radius:12px;background:#364224;color:#FDF7EA;font-size:15px;font-weight:600;text-decoration:none;">View event</a></p>` +
      mute.html +
      (input.accountLink
        ? `<p style="margin:0;font-size:14px;color:#68665A;">Turn these emails off on your <a href="${escapeHtml(input.accountLink)}" style="color:#68665A;">Account page</a>.</p>`
        : ''),
    ),
  };
}
