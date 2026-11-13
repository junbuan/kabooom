import type { Db } from '../../../src/lib/db/client';
import { user } from '../../../src/lib/db/schema';
import { newId } from '../../../src/lib/ids';
import type { SessionUser } from '../../../src/lib/session';

/** A signed-up person with a verified address of their own. */
export async function addUser(db: Db, name: string): Promise<SessionUser> {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '.');
  const row = { id: newId(), name, email: `${slug}-${newId().toLowerCase()}@example.com`, emailVerified: true, updatedAt: new Date() };
  await db.insert(user).values(row);
  return { id: row.id, name, email: row.email, image: null };
}
