import { eq, isNotNull, and } from 'drizzle-orm';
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
