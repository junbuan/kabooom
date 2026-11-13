import { eq } from 'drizzle-orm';
import type { Db } from './db/client';
import { profiles } from './db/schema';
import { validation } from './errors';
import type { SessionUser } from './session';

/** "How to pay me": a short note shown on closed bills to the people who owe you (spec §6.10). */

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
