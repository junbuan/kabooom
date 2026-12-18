import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb } from './helpers/db';
import { addUser } from './helpers/people';
import { events, participants, bills, billPhotos, billPeople, billShares } from '../../src/lib/db/schema';
import { newId } from '../../src/lib/ids';

let t: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const duplicate = { cause: { code: '23505' } };
const broken = { cause: { code: '23514' } };

async function eventWithHost() {
  const host = await addUser(t.db, 'Aina');
  const [event] = await t.db.insert(events)
    .values({ id: newId(), hostId: host.id, title: 'Steamboat Night', location: 'Haidilao SS15', startsAt: new Date() }).returning();
  const [hostRow] = await t.db.insert(participants)
    .values({ id: newId(), eventId: event.id, email: host.email, userId: host.id, role: 'host', answer: 'going' }).returning();
  return { host, event, hostRow };
}

async function billOn(eventId: string, payerId: string) {
  const [bill] = await t.db.insert(bills)
    .values({ id: newId(), eventId, payerParticipantId: payerId, createdByParticipantId: payerId, description: 'Haidilao SS15', totalSen: 27550 }).returning();
  return bill;
}

describe('tables for events and bills', () => {
  it('creates the new tables', async () => {
    const { rows } = await t.pool.query("select table_name from information_schema.tables where table_schema = 'public'");
    expect(rows.map(r => r.table_name)).toEqual(expect.arrayContaining(['events', 'participants', 'bills', 'bill_photos', 'bill_people', 'bill_shares', 'profiles']));
  });

  it('keeps one invitation per address per event', async () => {
    const { event } = await eventWithHost();
    await t.db.insert(participants).values({ id: newId(), eventId: event.id, email: 'mei@example.com', role: 'guest' });
    await expect(t.db.insert(participants).values({ id: newId(), eventId: event.id, email: 'mei@example.com', role: 'guest' })).rejects.toMatchObject(duplicate);
  });

  it('lets an account be in an event only once', async () => {
    const { event, host } = await eventWithHost();
    await expect(t.db.insert(participants).values({ id: newId(), eventId: event.id, email: 'other@example.com', userId: host.id, role: 'guest' })).rejects.toMatchObject(duplicate);
    await t.db.insert(participants).values({ id: newId(), eventId: event.id, email: 'a@example.com', role: 'guest' });
    await t.db.insert(participants).values({ id: newId(), eventId: event.id, email: 'b@example.com', role: 'guest' });
  });

  it('a person on a bill is a member or someone not on Kabooom, never both or neither', async () => {
    const { event, hostRow } = await eventWithHost();
    const bill = await billOn(event.id, hostRow.id);
    await expect(t.db.insert(billPeople).values({ id: newId(), billId: bill.id })).rejects.toMatchObject(broken);
    await expect(t.db.insert(billPeople).values({ id: newId(), billId: bill.id, participantId: hostRow.id, guestName: 'Uncle Lim' })).rejects.toMatchObject(broken);
  });

  it('lists a member once per bill', async () => {
    const { event, hostRow } = await eventWithHost();
    const bill = await billOn(event.id, hostRow.id);
    await t.db.insert(billPeople).values({ id: newId(), billId: bill.id, participantId: hostRow.id });
    await expect(t.db.insert(billPeople).values({ id: newId(), billId: bill.id, participantId: hostRow.id })).rejects.toMatchObject(duplicate);
  });

  it('stores photo bytes exactly', async () => {
    const { event, hostRow } = await eventWithHost();
    const bill = await billOn(event.id, hostRow.id);
    const bytes = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
    await t.db.insert(billPhotos).values({ billId: bill.id, contentType: 'image/jpeg', data: bytes, sizeBytes: bytes.length });
    const [row] = await t.db.select().from(billPhotos).where(eq(billPhotos.billId, bill.id));
    expect(Buffer.compare(row.data, bytes)).toBe(0);
  });

  it('removes everything under a bill or an event with it', async () => {
    const { event, hostRow } = await eventWithHost();
    const bill = await billOn(event.id, hostRow.id);
    const [person] = await t.db.insert(billPeople).values({ id: newId(), billId: bill.id, participantId: hostRow.id, mealSen: 6000, status: 'approved' }).returning();
    await t.db.insert(billShares).values({ billPersonId: person.id, billId: bill.id, amountSen: 27550, paymentStatus: 'paid' });
    await t.db.insert(billPhotos).values({ billId: bill.id, contentType: 'image/jpeg', data: Buffer.from([1]), sizeBytes: 1 });
    await t.db.delete(events).where(eq(events.id, event.id));
    for (const table of [bills, billPeople, billShares, billPhotos]) {
      const rows = await t.db.select().from(table);
      expect(rows.filter(r => ('billId' in r ? r.billId : r.id) === bill.id)).toHaveLength(0);
    }
  });
});
