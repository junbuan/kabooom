import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { recordActivity, userOfParticipant } from './activity';
import type { Db } from './db/client';
import { billPeople, billShares, bills, events, participants, profiles, user } from './db/schema';
import { parsePersonKey, withBillLock } from './bills/access';
import { startOfMalaysiaDay } from './datetime';
import { conflict, forbidden, limitExceeded, notFound } from './errors';
import { recordEmail } from './mail/log';
import type { Mailer } from './mail/mailer';
import { reminderEmail, type ReminderLine } from './mail/templates';
import { getPayDetails } from './profiles';
import type { SessionUser } from './session';

/**
 * Payment reminders (spec §6.4): a daily job emails people who still owe on closed bills, and the payer or
 * organiser can send one now with Remind.
 */

export const REMIND_EVERY_DAYS = 3;
export const MAX_AUTO_REMINDERS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

/** `baseUrl` is the site's address without a trailing slash (siteUrl in env.ts). */
export interface ReminderDeps { db: Db; mailer: Mailer; baseUrl: string }

/**
 * Anything before this moment was at least three days ago. Days are whole days in Malaysia: the job runs once a
 * day at about 9 AM, so a reminder sent at 9:00:05 on Monday is due again at 9:00:01 on Thursday, not Friday.
 */
function threeDaysBefore(now: Date): Date {
  return new Date(startOfMalaysiaDay(now).getTime() - (REMIND_EVERY_DAYS - 1) * DAY_MS);
}

/** What a reminder says about each of some shares, oldest bill first, with each payer's "How to pay me" looked up once. */
async function linesFor(db: Db, baseUrl: string, shareIds: string[]): Promise<Map<string, ReminderLine>> {
  const payer = participants;
  const rows = await db.select({
    billPersonId: billShares.billPersonId, amountSen: billShares.amountSen, billId: bills.id, eventId: bills.eventId,
    description: bills.description, eventTitle: events.title, payerUserId: payer.userId, payerName: user.name,
  })
    .from(billShares)
    .innerJoin(bills, eq(bills.id, billShares.billId))
    .innerJoin(events, eq(events.id, bills.eventId))
    .innerJoin(payer, eq(payer.id, bills.payerParticipantId))
    .innerJoin(user, eq(user.id, payer.userId))
    .where(inArray(billShares.billPersonId, shareIds))
    .orderBy(asc(bills.closedAt), asc(bills.id));
  const payDetails = new Map<string, string>();
  for (const row of rows) {
    if (row.payerUserId && !payDetails.has(row.payerUserId)) payDetails.set(row.payerUserId, await getPayDetails(db, row.payerUserId));
  }
  return new Map(rows.map(row => [row.billPersonId, {
    amountSen: row.amountSen,
    payerName: row.payerName,
    billDescription: row.description,
    eventTitle: row.eventTitle,
    link: `${baseUrl}/events/${row.eventId}/bills/${row.billId}`,
    payDetails: payDetails.get(row.payerUserId ?? '') ?? '',
  }]));
}

/** Sends one email and logs it. A failed send is logged and reported, never thrown. */
async function deliver(deps: ReminderDeps, to: string, content: ReturnType<typeof reminderEmail>, sentBy: string | null): Promise<boolean> {
  try {
    await deps.mailer.send({ to, ...content });
    await recordEmail(deps.db, { kind: 'reminder', toEmail: to, sentBy, status: 'sent' });
    return true;
  } catch (error) {
    await recordEmail(deps.db, { kind: 'reminder', toEmail: to, sentBy, status: 'failed', error: error instanceof Error ? error.message : String(error) });
    return false;
  }
}

/**
 * Whether a share is due an automatic reminder (spec §6.4): owed on a bill closed at least three days ago, by someone on
 * Kaboom other than the payer, not reminded about it in three days, fewer than five automatic reminders so far, and
 * they haven't turned them off. Written over the share `s`, its bill `b`, its person `bp`, their place in the event
 * `p` and their account `u`.
 */
const isDue = (cutoff: Date) => sql`b.id = s.bill_id and bp.id = s.bill_person_id and p.id = bp.participant_id and u.id = p.user_id
  and b.status = 'closed' and b.closed_at < ${cutoff}
  and s.payment_status = 'owed' and s.amount_sen > 0
  and bp.participant_id <> b.payer_participant_id
  and (s.reminded_at is null or s.reminded_at < ${cutoff})
  and s.auto_reminders < ${MAX_AUTO_REMINDERS}
  and not exists (select 1 from ${profiles} as pr where pr.user_id = u.id and pr.auto_reminders_off)`;

/**
 * The daily job: each person gets one email listing everything they owe. People are claimed one at a time, just before
 * their email, each in one statement that also records the reminder, so a job delivered twice, or two runs at once,
 * never remind anyone twice: the second finds nothing left to claim. A run cut short (a dropped connection, the
 * function's time limit) leaves everyone it hadn't reached still due, for a retry or the next day's run; only someone
 * whose email was on its way waits for their next due date. A failed send waits for the next due date too, and isn't
 * counted toward the five. Returns how many emails went out and how many shares they covered.
 */
export async function sendDueReminders(deps: ReminderDeps, now = new Date()): Promise<{ emails: number; shares: number }> {
  const cutoff = threeDaysBefore(now);
  const due = await deps.db.execute<{ bill_person_id: string; email: string; user_id: string }>(sql`
    select s.bill_person_id, u.email, u.id as user_id
    from ${billShares} as s, ${bills} as b, ${billPeople} as bp, ${participants} as p, ${user} as u
    where ${isDue(cutoff)}`);
  if (due.rows.length === 0) return { emails: 0, shares: 0 };

  // Each person's lines, oldest bill first, and people in the order of their oldest bill. They're read before anyone is
  // claimed, so nothing between a claim and its email can fail.
  const ownerOf = new Map(due.rows.map(row => [row.bill_person_id, row]));
  const byPerson = new Map<string, { email: string; lines: Map<string, ReminderLine> }>();
  for (const [shareId, line] of await linesFor(deps.db, deps.baseUrl, [...ownerOf.keys()])) {
    const { user_id: userId, email } = ownerOf.get(shareId)!;
    const person = byPerson.get(userId) ?? { email, lines: new Map<string, ReminderLine>() };
    person.lines.set(shareId, line);
    byPerson.set(userId, person);
  }

  const accountLink = `${deps.baseUrl}/account`;
  let emails = 0;
  let shares = 0;
  for (const [userId, person] of byPerson) {
    // Only what's still due: another run may have claimed it first, or it was paid meanwhile.
    const claimed = await deps.db.execute<{ bill_person_id: string }>(sql`
      update ${billShares} as s
      set reminded_at = ${now}, auto_reminders = s.auto_reminders + 1
      from ${bills} as b, ${billPeople} as bp, ${participants} as p, ${user} as u
      where ${isDue(cutoff)} and s.bill_person_id in ${[...person.lines.keys()]}
      returning s.bill_person_id`);
    const ids = new Set(claimed.rows.map(row => row.bill_person_id));
    if (ids.size === 0) continue;
    const lines = [...person.lines].filter(([shareId]) => ids.has(shareId)).map(([, line]) => line);
    if (await deliver(deps, person.email, reminderEmail({ lines, accountLink }), null)) {
      emails += 1;
      shares += lines.length;
      // Only once the email has gone, so the log never claims a reminder that didn't arrive (spec §6.6).
      await recordActivity(deps.db, {
        kind: 'auto_reminder', eventId: null, actorUserId: null,
        details: { amountSen: lines.reduce((sum, line) => sum + line.amountSen, 0) }, to: [userId],
      }, now);
    } else {
      // Not sent: it doesn't count as one of the five, but it still waits for the next due date (spec §6.4).
      await deps.db.update(billShares).set({ autoReminders: sql`${billShares.autoReminders} - 1` })
        .where(inArray(billShares.billPersonId, [...ids]));
    }
  }
  return { emails, shares };
}

/**
 * Remind: the payer or the organiser reminds someone about their share on a closed bill now. It counts as the
 * last reminder for the share, but not toward the automatic five, and it can be sent once a day. Turning off
 * automatic reminders doesn't stop it. The reminder is recorded under the bill's lock, then the email goes out
 * after it's released, so the bill's other buttons never wait for the mail server. If the email can't be sent,
 * the record is taken back, so it can be tried again.
 */
export async function remindNow(deps: ReminderDeps, actor: SessionUser, billId: string, personKey: string, now = new Date()): Promise<void> {
  const claimed = await withBillLock(deps.db, actor, billId, async (tx, bill) => {
    if (!bill.canManage) throw forbidden();
    if (bill.status !== 'closed') throw conflict('This bill is still open.');
    const { kind, id } = parsePersonKey(personKey);
    if (kind !== 'member') throw conflict('Only people on Kaboom can be reminded.');
    const [share] = await tx.select({
      billPersonId: billShares.billPersonId, paymentStatus: billShares.paymentStatus, amountSen: billShares.amountSen,
      remindedAt: billShares.remindedAt, email: user.email, userId: user.id, name: user.name,
    })
      .from(billPeople)
      .innerJoin(billShares, eq(billShares.billPersonId, billPeople.id))
      .innerJoin(participants, eq(participants.id, billPeople.participantId))
      .innerJoin(user, eq(user.id, participants.userId))
      .where(and(eq(billPeople.billId, bill.billId), eq(billPeople.participantId, id)));
    if (!share) throw notFound();
    if (share.paymentStatus !== 'owed' || share.amountSen === 0) throw conflict('This payment changed. Check it again.');
    if (share.remindedAt && share.remindedAt >= startOfMalaysiaDay(now)) throw limitExceeded('Reminded today. You can remind again tomorrow.');
    await tx.update(billShares).set({ remindedAt: now }).where(eq(billShares.billPersonId, share.billPersonId));
    const owed = (await linesFor(tx, deps.baseUrl, [share.billPersonId])).get(share.billPersonId)!;
    const payerUserId = await userOfParticipant(tx, bill.payerParticipantId);
    return {
      shareId: share.billPersonId, previous: share.remindedAt, email: share.email, owed, eventId: bill.eventId, payerUserId,
      subject: { userId: share.userId, name: share.name },
    };
  });

  if (!(await deliver(deps, claimed.email, reminderEmail({ lines: [claimed.owed], remindedBy: actor.name }), actor.id))) {
    // Not sent: take this Remind back, unless another reminder has been recorded for the share since.
    await deps.db.update(billShares).set({ remindedAt: claimed.previous })
      .where(and(eq(billShares.billPersonId, claimed.shareId), eq(billShares.remindedAt, now)));
    throw new Error('The reminder could not be sent.');
  }
  // Only once the email has gone (spec §6.6).
  await recordActivity(deps.db, {
    kind: 'reminded', eventId: claimed.eventId, billId, actorUserId: actor.id,
    details: {
      actorName: actor.name, eventTitle: claimed.owed.eventTitle, billDescription: claimed.owed.billDescription,
      payerName: claimed.owed.payerName, payerUserId: claimed.payerUserId, amountSen: claimed.owed.amountSen,
      subjectUserId: claimed.subject.userId, subjectName: claimed.subject.name,
    },
    // The payer hears about a reminder for money owed to them, even one the organiser sent.
    to: [actor.id, claimed.subject.userId, claimed.payerUserId],
  }, now);
}
