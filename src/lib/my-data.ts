import { and, asc, desc, eq, inArray, or } from 'drizzle-orm';
import { plainMinor } from './currency';
import type { Db } from './db/client';
import { activity, billPeople, bills, billShares, emailLog, events, participants, profiles, user } from './db/schema';
import type { SessionUser } from './session';

/**
 * "Download my data": everything Kabooom keeps about one person, as one file they can keep, read or take elsewhere (the access
 * Malaysia's PDPA gives, done without asking anyone). It holds the person's own account and settings, their place in each event,
 * their share of each bill, their notifications and a record of the emails sent to them: what they can already see in the app,
 * and nothing that belongs to somebody else, such as another person's address or pay details, or a receipt photo or transfer slip.
 * It only reads.
 */

/** The most notifications and emails the file lists, newest first, so one very busy account still downloads quickly. */
export const EXPORT_ROWS = 2000;

export interface MyData {
  exportedAt: string;
  about: string;
  account: { name: string; email: string; emailVerified: boolean; joined: string };
  settings: {
    howToPayMe: string;
    hasPaymentQrCode: boolean;
    automaticPaymentReminders: boolean;
    emailsAboutChanges: boolean;
    emailTheDayBeforeAnEvent: boolean;
  };
  events: {
    id: string; title: string; place: string; startsAt: string; endsAt: string | null; allDay: boolean; cancelled: boolean;
    /** The plan, once you have answered; an invitation not yet answered doesn't show one in the app, so it doesn't here. */
    plan: string | null;
    role: 'organiser' | 'guest'; answer: string; invited: string; answered: string | null; left: string | null; muted: boolean;
  }[];
  bills: {
    id: string; eventId: string; eventTitle: string; description: string; status: string; splitMode: string; paidBy: string;
    currency: string; totalInCurrency: string; totalRinggit: string; created: string;
    /** Your place on it: null if you only paid it. */
    you: { mealStatus: string; meal: string | null; shareRinggit: string | null; payment: string | null } | null;
  }[];
  notifications: { id: number; kind: string; when: string; seen: string | null; eventId: string | null; billId: string | null; details: unknown }[];
  emailsSentToYou: { kind: string; status: string; when: string }[];
}

const iso = (at: Date | null): string | null => (at ? at.toISOString() : null);
const ringgit = (sen: number): string => (sen / 100).toFixed(2);

export async function exportMyData(db: Db, actor: SessionUser, now = new Date()): Promise<MyData> {
  const [account] = await db.select().from(user).where(eq(user.id, actor.id));
  const [profile] = await db.select().from(profiles).where(eq(profiles.userId, actor.id));
  const mine = await db.select({ participant: participants, event: events }).from(participants)
    .innerJoin(events, eq(events.id, participants.eventId))
    .where(eq(participants.userId, actor.id))
    .orderBy(asc(events.startsAt), asc(events.id));
  const mineIds = mine.map(row => row.participant.id);

  // Bills you are on, or paid, with who paid them. Names are as the app shows them to a member.
  const billRows = mineIds.length === 0 ? [] : await db.select({ bill: bills, you: billPeople, share: billShares, eventTitle: events.title })
    .from(bills)
    .innerJoin(events, eq(events.id, bills.eventId))
    .leftJoin(billPeople, and(eq(billPeople.billId, bills.id), inArray(billPeople.participantId, mineIds)))
    .leftJoin(billShares, eq(billShares.billPersonId, billPeople.id))
    .where(or(inArray(bills.payerParticipantId, mineIds), inArray(billPeople.participantId, mineIds)))
    .orderBy(desc(bills.createdAt), desc(bills.id));
  const payerIds = [...new Set(billRows.map(row => row.bill.payerParticipantId))];
  const payers = payerIds.length === 0 ? [] : await db.select({ id: participants.id, name: user.name }).from(participants)
    .innerJoin(user, eq(user.id, participants.userId)).where(inArray(participants.id, payerIds));
  const payerName = new Map(payers.map(payer => [payer.id, payer.name]));

  const lines = await db.select().from(activity).where(eq(activity.userId, actor.id)).orderBy(desc(activity.id)).limit(EXPORT_ROWS);
  const mails = await db.select({ kind: emailLog.kind, status: emailLog.status, createdAt: emailLog.createdAt }).from(emailLog)
    .where(eq(emailLog.toEmail, actor.email)).orderBy(desc(emailLog.id)).limit(EXPORT_ROWS);

  return {
    exportedAt: now.toISOString(),
    about: 'Everything Kabooom keeps about you. Amounts are in ringgit unless a bill says another currency. Times are UTC.',
    account: { name: account.name, email: account.email, emailVerified: account.emailVerified, joined: account.createdAt.toISOString() },
    settings: {
      howToPayMe: profile?.payDetails ?? '',
      hasPaymentQrCode: profile?.payQr != null,
      automaticPaymentReminders: !(profile?.autoRemindersOff ?? false),
      emailsAboutChanges: !(profile?.noticesOff ?? false),
      emailTheDayBeforeAnEvent: !(profile?.eventRemindersOff ?? false),
    },
    events: mine.map(({ participant, event }) => ({
      id: event.id, title: event.title, place: event.location, startsAt: event.startsAt.toISOString(), endsAt: iso(event.endsAt), allDay: event.allDay,
      cancelled: event.cancelledAt !== null,
      plan: participant.answer === 'invited' ? null : event.description,
      role: participant.role === 'host' ? 'organiser' : 'guest', answer: participant.answer, invited: participant.invitedAt.toISOString(),
      answered: iso(participant.answeredAt), left: iso(participant.leftAt), muted: participant.mutedAt !== null,
    })),
    bills: billRows.map(({ bill, you, share, eventTitle }) => ({
      id: bill.id, eventId: bill.eventId, eventTitle, description: bill.description, status: bill.status, splitMode: bill.splitMode,
      paidBy: payerName.get(bill.payerParticipantId) ?? '', currency: bill.currency, totalInCurrency: plainMinor(bill.foreignTotal ?? bill.totalSen, bill.currency), totalRinggit: ringgit(bill.totalSen),
      created: bill.createdAt.toISOString(),
      you: you ? { mealStatus: you.status, meal: you.mealSen === null ? null : plainMinor(you.mealSen, bill.currency), shareRinggit: share ? ringgit(share.amountSen) : null, payment: share?.paymentStatus ?? null } : null,
    })),
    notifications: lines.map(line => ({
      id: line.id, kind: line.kind, when: line.createdAt.toISOString(), seen: iso(line.readAt), eventId: line.eventId, billId: line.billId, details: line.details,
    })),
    emailsSentToYou: mails.map(mail => ({ kind: mail.kind, status: mail.status, when: mail.createdAt.toISOString() })),
  };
}
