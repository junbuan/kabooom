import { sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { rateLimit } from '../db/schema';
import { newId } from '../ids';

/**
 * How many receipts one person may have read in a short while. Each reading is a call to Google on an allowance that everyone on
 * Kabooom shares, so one person's script could use it up for the rest. Twenty in ten minutes is far more than anyone adding a
 * trip's bills needs.
 *
 * The count is kept in the sign-in library's table, which clears out rows older than its longest window, ten minutes: a longer
 * window here would be forgotten halfway.
 */
export const MAX_READINGS = 20;
export const READINGS_WINDOW_MS = 10 * 60 * 1000;

/** Counts one reading, and says whether it may go ahead. One query, so two at the same moment can't both take the last place. */
export async function countReading(db: Db, userId: string, now = new Date()): Promise<boolean> {
  const at = now.getTime();
  const started = sql`${rateLimit.lastRequest} > ${at - READINGS_WINDOW_MS}`;
  const [row] = await db.insert(rateLimit).values({ id: newId(), key: `receipts:${userId}`, count: 1, lastRequest: at })
    .onConflictDoUpdate({
      target: rateLimit.key,
      // The time is when the ten minutes began, not when the last one was asked for: trying again doesn't put the end off.
      set: {
        count: sql`case when ${started} then ${rateLimit.count} + 1 else 1 end`,
        lastRequest: sql`case when ${started} then ${rateLimit.lastRequest} else ${at} end`,
      },
    })
    .returning({ count: rateLimit.count });
  return row.count <= MAX_READINGS;
}
