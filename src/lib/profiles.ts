import { eq, isNotNull, and, sql } from 'drizzle-orm';
import { PHOTO_REFUSED } from './bills/copy';
import type { Db } from './db/client';
import { profiles } from './db/schema';
import { validation } from './errors';
import { MAX_PHOTO_BYTES, sniffImageType } from './receipts/photo';
import type { SessionUser } from './session';

/**
 * "How to pay me": a short note, and optionally a DuitNow or bank QR code, shown on closed bills to the
 * people who owe you (spec §6.10).
 */

export const PAY_DETAILS_MAX = 200;

/** What's wrong with a "How to pay me" note, or undefined when it can be saved. Edit profile shows it beside the field. */
export function payDetailsProblem(text: string): string | undefined {
  return text.trim().length > PAY_DETAILS_MAX ? 'Keep it to 200 characters or fewer.' : undefined;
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

/** Someone's payment QR code, or null when they haven't added one. */
export async function getPayQr(db: Db, userId: string): Promise<{ contentType: string; data: Buffer } | null> {
  const [row] = await db.select({ contentType: profiles.payQrType, data: profiles.payQr }).from(profiles)
    .where(and(eq(profiles.userId, userId), isNotNull(profiles.payQr)));
  return row?.contentType && row.data ? { contentType: row.contentType, data: row.data } : null;
}

/**
 * When someone's payment QR code last changed, as a number for the picture's address, or null when they have
 * none. A new picture gets a new address, so a page that already showed the old one fetches it afresh (spec §6.2).
 */
export async function getPayQrVersion(db: Db, userId: string): Promise<number | null> {
  const [row] = await db.select({ updatedAt: profiles.updatedAt }).from(profiles)
    .where(and(eq(profiles.userId, userId), isNotNull(profiles.payQr)));
  return row ? row.updatedAt.getTime() : null;
}

/**
 * Someone's profile as the Account page shows it: the note, the QR code's version (null without one) and whether
 * automatic reminders are on (spec §6.4: on unless turned off; a friend's Remind reaches them either way).
 */
export async function getProfile(db: Db, userId: string): Promise<{ payDetails: string; qrVersion: number | null; autoReminders: boolean }> {
  const [row] = await db.select({
    payDetails: profiles.payDetails,
    hasQr: sql<boolean>`${profiles.payQr} is not null`,
    updatedAt: profiles.updatedAt,
    off: profiles.autoRemindersOff,
  }).from(profiles).where(eq(profiles.userId, userId));
  return { payDetails: row?.payDetails ?? '', qrVersion: row?.hasQr ? row.updatedAt.getTime() : null, autoReminders: !(row?.off ?? false) };
}

/** What Edit profile saves besides the name (spec §6.3): the note, the QR code (new, kept or removed) and reminders. */
export interface ProfileChanges { payDetails: string; qr: Uint8Array | 'keep' | 'remove'; autoReminders: boolean }

/**
 * Saves everything on Edit profile except the name, in one go: every part is checked first, so a refused
 * note or picture saves nothing. A picture is stored as the image type its bytes show. Each save moves the QR
 * code's version, so pages fetch the picture afresh.
 */
export async function saveProfile(db: Db, actor: SessionUser, changes: ProfileChanges, now = new Date()): Promise<void> {
  const noteProblem = payDetailsProblem(changes.payDetails);
  if (noteProblem) throw validation({ payDetails: noteProblem });
  const payDetails = changes.payDetails.trim();
  let qr: { payQr: Buffer | null; payQrType: string | null } | undefined;
  if (changes.qr === 'remove') {
    qr = { payQr: null, payQrType: null };
  } else if (changes.qr !== 'keep') {
    const qrProblem = payQrProblem(changes.qr);
    if (qrProblem) throw validation({ payQr: qrProblem });
    qr = { payQr: Buffer.from(changes.qr), payQrType: sniffImageType(changes.qr)! };
  }
  const values = { payDetails, autoRemindersOff: !changes.autoReminders, updatedAt: now, ...qr };
  await db.insert(profiles).values({ userId: actor.id, ...values })
    .onConflictDoUpdate({ target: profiles.userId, set: values });
}
