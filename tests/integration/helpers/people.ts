import { and, eq } from 'drizzle-orm';
import type { Db } from '../../../src/lib/db/client';
import { participants, user } from '../../../src/lib/db/schema';
import { createEvent } from '../../../src/lib/events';
import { addBill, type BillInput } from '../../../src/lib/bills/write';
import { newId } from '../../../src/lib/ids';
import type { SessionUser } from '../../../src/lib/session';

/** A signed-up person with a verified address of their own. */
export async function addUser(db: Db, name: string): Promise<SessionUser> {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '.');
  const row = { id: newId(), name, email: `${slug}-${newId().toLowerCase()}@example.com`, emailVerified: true, updatedAt: new Date() };
  await db.insert(user).values(row);
  return { id: row.id, name, email: row.email, image: null };
}

/**
 * An event ("Steamboat Night" unless `title` says otherwise, 30 January 2027 at 7 PM) organised by `organiser`
 * with `members` already joined, in the order given: each is invited a
 * second after the last, so the bill order in tests is fixed (organiser first, then members in order).
 * `pid` gives a person's participant id in the event.
 */
export async function eventWithMembers(
  db: Db, organiser: SessionUser, members: SessionUser[], title = 'Steamboat Night',
): Promise<{ eventId: string; pid: (u: SessionUser) => string }> {
  const { id: eventId } = await createEvent(db, organiser, { title, startDate: '2027-01-30', startTime: '19:00', place: 'Haidilao SS15' });
  const start = Date.now();
  for (const [i, member] of members.entries()) {
    const at = new Date(start + (i + 1) * 1000);
    await db.insert(participants).values({
      id: newId(), eventId, email: member.email, userId: member.id, role: 'guest', answer: 'going', sendStatus: 'sent', invitedAt: at, answeredAt: at,
    });
  }
  const rows = await db.select({ id: participants.id, userId: participants.userId }).from(participants).where(eq(participants.eventId, eventId));
  const ids = new Map(rows.map(r => [r.userId, r.id]));
  return {
    eventId,
    pid: (u: SessionUser) => {
      const id = ids.get(u.id);
      if (!id) throw new Error(`${u.name} is not in this event`);
      return id;
    },
  };
}

/** The participant row of `person` in `eventId`. */
export async function participantOf(db: Db, eventId: string, person: SessionUser) {
  const [row] = await db.select().from(participants).where(and(eq(participants.eventId, eventId), eq(participants.userId, person.id)));
  return row;
}

/** A bill on `eventId` paid by `payer`: "Haidilao SS15", RM 275.50, split by what each person ate. Returns its id. */
export async function billFor(db: Db, payer: SessionUser, eventId: string, overrides: Partial<BillInput> = {}): Promise<string> {
  const { id } = await addBill(db, payer, eventId, { description: 'Haidilao SS15', total: '275.50', splitMode: 'by_meal', ...overrides });
  return id;
}
