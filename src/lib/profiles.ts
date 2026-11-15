import { eq, isNotNull, and, sql } from 'drizzle-orm';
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

/** Someone's "How to pay me", or '' when they haven't written one. */
export async function getPayDetails(db: Db, userId: string): Promise<string> {
  const [row] = await db.select({ payDetails: profiles.payDetails }).from(profiles).where(eq(profiles.userId, userId));
  return row?.payDetails ?? '';
}

/** Saves the actor's "How to pay me". An empty note clears it. */
export async function setPayDetails(db: Db, actor: SessionUser, text: string): Promise<void> {
  const payDetails = text.trim();
  if (payDetails.length > PAY_DETAILS_MAX) throw validation({ payDetails: 'Keep it to 200 characters or fewer.' });
  await db.insert(profiles).values({ userId: actor.id, payDetails })
    .onConflictDoUpdate({ target: profiles.userId, set: { payDetails, updatedAt: new Date() } });
}

const QR_REFUSED = "That photo can't be used. Try another.";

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
 * Saves the actor's payment QR code, or removes it with null. Like receipt photos, it is kept only when its
 * bytes really are an image (JPEG, PNG or WebP) of at most 1.5 MiB, and it is stored as the type they show.
 */
export async function setPayQr(db: Db, actor: SessionUser, bytes: Uint8Array | null): Promise<void> {
  if (bytes === null) {
    await db.update(profiles).set({ payQr: null, payQrType: null, updatedAt: new Date() }).where(eq(profiles.userId, actor.id));
    return;
  }
  const contentType = sniffImageType(bytes);
  if (!contentType || bytes.length > MAX_PHOTO_BYTES) throw validation({ payQr: QR_REFUSED });
  const qr = { payQr: Buffer.from(bytes), payQrType: contentType };
  await db.insert(profiles).values({ userId: actor.id, ...qr })
    .onConflictDoUpdate({ target: profiles.userId, set: { ...qr, updatedAt: new Date() } });
}

/** Whether someone gets the daily emails about money they owe (spec §6.4). On unless they turned them off. */
export async function getAutoReminders(db: Db, userId: string): Promise<boolean> {
  const [row] = await db.select({ off: profiles.autoRemindersOff }).from(profiles).where(eq(profiles.userId, userId));
  return !(row?.off ?? false);
}

/** Turns the actor's automatic reminders on or off. A friend's Remind still reaches them either way. */
export async function setAutoReminders(db: Db, actor: SessionUser, on: boolean): Promise<void> {
  await db.insert(profiles).values({ userId: actor.id, autoRemindersOff: !on })
    .onConflictDoUpdate({ target: profiles.userId, set: { autoRemindersOff: !on, updatedAt: new Date() } });
}

/** Someone's profile as the Account page shows it: the note, the QR code's version (null without one) and reminders. */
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
 * note or picture saves nothing. Each save moves the QR code's version, so pages fetch the picture afresh.
 */
export async function saveProfile(db: Db, actor: SessionUser, changes: ProfileChanges, now = new Date()): Promise<void> {
  const payDetails = changes.payDetails.trim();
  if (payDetails.length > PAY_DETAILS_MAX) throw validation({ payDetails: 'Keep it to 200 characters or fewer.' });
  let qr: { payQr: Buffer | null; payQrType: string | null } | undefined;
  if (changes.qr === 'remove') {
    qr = { payQr: null, payQrType: null };
  } else if (changes.qr !== 'keep') {
    const contentType = sniffImageType(changes.qr);
    if (!contentType || changes.qr.length > MAX_PHOTO_BYTES) throw validation({ payQr: QR_REFUSED });
    qr = { payQr: Buffer.from(changes.qr), payQrType: contentType };
  }
  const values = { payDetails, autoRemindersOff: !changes.autoReminders, updatedAt: now, ...qr };
  await db.insert(profiles).values({ userId: actor.id, ...values })
    .onConflictDoUpdate({ target: profiles.userId, set: values });
}
