import { eq, isNotNull, and, sql } from 'drizzle-orm';
import { PHOTO_REFUSED } from './messages';
import type { Db } from './db/client';
import { participants, profiles } from './db/schema';
import { validation } from './errors';
import { MAX_PHOTO_BYTES, sniffImageType } from './receipts/photo';
import type { SessionUser } from './session';

/**
 * "How to pay me": a note, and optionally a DuitNow or bank QR code, shown on closed bills to the people who owe you (spec §6.10).
 * The note can take several lines, one for each way to pay (review suggestion 13).
 */

export const PAY_DETAILS_MAX = 600;

/** A note as stored: browsers send line breaks as CRLF, and each becomes one \n; the ends are trimmed. */
export function normalisePayDetails(text: string): string {
  return text.replace(/\r\n?/g, '\n').trim();
}

/** What's wrong with a "How to pay me" note, or undefined when it can be saved. Edit profile shows it beside the field. */
export function payDetailsProblem(text: string): string | undefined {
  return normalisePayDetails(text).length > PAY_DETAILS_MAX ? 'Keep it to 600 characters or fewer.' : undefined;
}

/**
 * What's wrong with a payment QR picture, or undefined when it can be saved. Like receipt photos, it is kept
 * only when its bytes really are an image (JPEG, PNG or WebP) of at most 1.5 MiB.
 */
export function payQrProblem(bytes: Uint8Array): string | undefined {
  return !sniffImageType(bytes) || bytes.length > MAX_PHOTO_BYTES ? PHOTO_REFUSED : undefined;
}

/** Someone's "How to pay me", or '' when they haven't written one. */
export async function getPayDetails(db: Db, userId: string): Promise<string> {
  const [row] = await db.select({ payDetails: profiles.payDetails }).from(profiles).where(eq(profiles.userId, userId));
  return row?.payDetails ?? '';
}

/** A payment QR code, with its version: when it last changed, as a number for its address (spec §6.2). */
export interface PayQr { contentType: string; data: Buffer; version: number }

const qrColumns = { contentType: profiles.payQrType, data: profiles.payQr, updatedAt: profiles.updatedAt };
const qrOf = (row: { contentType: string | null; data: Buffer | null; updatedAt: Date } | undefined): PayQr | null =>
  row?.contentType && row.data ? { contentType: row.contentType, data: row.data, version: row.updatedAt.getTime() } : null;

/** Someone's payment QR code, or null when they haven't added one. */
export async function getPayQr(db: Db, userId: string): Promise<PayQr | null> {
  const [row] = await db.select(qrColumns).from(profiles).where(and(eq(profiles.userId, userId), isNotNull(profiles.payQr)));
  return qrOf(row);
}

/** The payment QR code of someone in an event, by their participant id; null without one, or without an account. */
export async function getPayQrOfParticipant(db: Db, participantId: string): Promise<PayQr | null> {
  const [row] = await db.select(qrColumns).from(participants)
    .innerJoin(profiles, eq(profiles.userId, participants.userId))
    .where(and(eq(participants.id, participantId), isNotNull(profiles.payQr)));
  return qrOf(row);
}

export interface Profile {
  payDetails: string;
  /**
   * When the QR code last changed, as a number for the picture's address, or null without one. A new picture gets a
   * new address, so a page that already showed the old one fetches it afresh (spec §6.2).
   */
  qrVersion: number | null;
  /** On unless turned off (spec §6.4); a friend's Remind reaches them either way. */
  autoReminders: boolean;
  /** On unless turned off: emails when a date is picked, an event changes or is cancelled, or a bill closes (review #1). */
  notices: boolean;
  /** On unless turned off: an email the day before an event they are going to (or might go to). */
  eventReminders: boolean;
}

const profileColumns = {
  payDetails: profiles.payDetails,
  hasQr: sql<boolean>`${profiles.payQr} is not null`,
  updatedAt: profiles.updatedAt,
  off: profiles.autoRemindersOff,
  noticesOff: profiles.noticesOff,
  eventRemindersOff: profiles.eventRemindersOff,
};
const profileOf = (row: { payDetails: string; hasQr: boolean; updatedAt: Date; off: boolean; noticesOff: boolean; eventRemindersOff: boolean } | undefined): Profile => ({
  payDetails: row?.payDetails ?? '',
  qrVersion: row?.hasQr ? row.updatedAt.getTime() : null,
  autoReminders: !(row?.off ?? false),
  notices: !(row?.noticesOff ?? false),
  eventReminders: !(row?.eventRemindersOff ?? false),
});

/** Someone's profile as the Account page shows it. Someone who never saved one has the defaults. */
export async function getProfile(db: Db, userId: string): Promise<Profile> {
  const [row] = await db.select(profileColumns).from(profiles).where(eq(profiles.userId, userId));
  return profileOf(row);
}

/** The profile of someone in an event, by their participant id, such as a bill's payer. */
export async function getProfileOfParticipant(db: Db, participantId: string): Promise<Profile> {
  const [row] = await db.select(profileColumns).from(participants)
    .innerJoin(profiles, eq(profiles.userId, participants.userId))
    .where(eq(participants.id, participantId));
  return profileOf(row);
}

/**
 * What Edit profile saves besides the name (spec §6.3): the note, the QR code (new, kept or removed), reminders and emails about
 * changes and about tomorrow's events. `notices` and `eventReminders` left out keep them as they were.
 */
export interface ProfileChanges { payDetails: string; qr: Uint8Array | 'keep' | 'remove'; autoReminders: boolean; notices?: boolean; eventReminders?: boolean }

/**
 * Saves everything on Edit profile except the name, in one go: every part is checked first, so a refused
 * note or picture saves nothing. A picture is stored as the image type its bytes show. Each save moves the QR
 * code's version, so pages fetch the picture afresh.
 */
export async function saveProfile(db: Db, actor: SessionUser, changes: ProfileChanges, now = new Date()): Promise<void> {
  const noteProblem = payDetailsProblem(changes.payDetails);
  if (noteProblem) throw validation({ payDetails: noteProblem });
  const payDetails = normalisePayDetails(changes.payDetails);
  let qr: { payQr: Buffer | null; payQrType: string | null } | undefined;
  if (changes.qr === 'remove') {
    qr = { payQr: null, payQrType: null };
  } else if (changes.qr !== 'keep') {
    const qrProblem = payQrProblem(changes.qr);
    if (qrProblem) throw validation({ payQr: qrProblem });
    qr = { payQr: Buffer.from(changes.qr), payQrType: sniffImageType(changes.qr)! };
  }
  const values = {
    payDetails, autoRemindersOff: !changes.autoReminders, updatedAt: now, ...qr,
    ...(changes.notices === undefined ? {} : { noticesOff: !changes.notices }),
    ...(changes.eventReminders === undefined ? {} : { eventRemindersOff: !changes.eventReminders }),
  };
  await db.insert(profiles).values({ userId: actor.id, ...values })
    .onConflictDoUpdate({ target: profiles.userId, set: values });
}
