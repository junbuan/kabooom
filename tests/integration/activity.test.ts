import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { sql } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { listActivity, recordActivity } from '../../src/lib/activity';
import { deleteBill } from '../../src/lib/bills/write';
import { deleteEvent } from '../../src/lib/events';

/** The activity record (spec §6.6): one row per person who should see a line. */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

describe('the activity record', () => {
  it('gives each recipient one row, and nobody else', async () => {
    const [aina, fariq, sam] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Sam')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    await recordActivity(t.db, {
      kind: 'bill_closed', eventId, actorUserId: aina.id,
      details: { billDescription: 'Haidilao SS15', owingCount: 1, owingSen: 3000 },
      to: [aina.id, fariq.id, aina.id, null], perRecipient: { [fariq.id]: { yourShareSen: 3000 } },
    });
    const closed = async (who: { id: string }) =>
      (await listActivity(t.db, { id: who.id, name: '', email: '', image: null })).rows.filter(row => row.kind === 'bill_closed');
    const [ainas, fariqs] = [await closed(aina), await closed(fariq)];
    expect(ainas).toHaveLength(1);
    expect(fariqs).toHaveLength(1);
    expect(ainas[0]).toMatchObject({ eventId, billId: null, actorUserId: aina.id, details: { billDescription: 'Haidilao SS15', owingCount: 1, owingSen: 3000 } });
    expect(ainas[0].details.yourShareSen).toBeUndefined();
    expect(fariqs[0].details.yourShareSen).toBe(3000);
    expect((await listActivity(t.db, sam)).rows).toEqual([]);
    // With nobody to tell, nothing is written.
    await recordActivity(t.db, { kind: 'link_reset', eventId, actorUserId: aina.id, details: {}, to: [null, undefined] });
    expect((await listActivity(t.db, aina)).rows.filter(row => row.kind === 'link_reset')).toEqual([]);
  });

  it('pages newest first, 50 at a time', async () => {
    const mei = await addUser(t.db, 'Mei');
    for (let i = 0; i < 55; i++) {
      await recordActivity(t.db, { kind: 'auto_reminder', eventId: null, actorUserId: null, details: { amountSen: i }, to: [mei.id] });
    }
    const first = await listActivity(t.db, mei);
    expect(first.rows).toHaveLength(50);
    expect(first.hasOlder).toBe(true);
    expect(first.rows[0].details.amountSen).toBe(54);
    const older = await listActivity(t.db, mei, { before: first.rows[49].id });
    expect(older.rows.map(row => row.details.amountSen)).toEqual([4, 3, 2, 1, 0]);
    expect(older.hasOlder).toBe(false);
  });

  it("removes an event's lines with it, and keeps a deleted bill's", async () => {
    const jun = await addUser(t.db, 'Jun');
    const { eventId } = await eventWithMembers(t.db, jun, []);
    const billId = await billFor(t.db, jun, eventId);
    await recordActivity(t.db, { kind: 'bill_added', eventId, billId, actorUserId: jun.id, details: { billDescription: 'Haidilao SS15' }, to: [jun.id] });
    await deleteBill(t.db, jun, billId);
    const added = (await listActivity(t.db, jun)).rows.filter(row => row.kind === 'bill_added');
    expect(added.length).toBeGreaterThan(0);
    expect(added.every(row => row.billId === null && row.eventId === eventId)).toBe(true);
    await deleteEvent(t.db, jun, eventId);
    expect((await listActivity(t.db, jun)).rows.filter(row => row.eventId !== null)).toEqual([]);
  });

  it("indexes lines by event and by bill, so deleting either needn't read the whole log", async () => {
    const { rows } = await t.db.execute<{ indexdef: string }>(sql`select indexdef from pg_indexes where tablename = 'activity'`);
    const defs = rows.map(row => row.indexdef);
    expect(defs.some(def => /\(event_id\)/.test(def))).toBe(true);
    expect(defs.some(def => /\(bill_id\)/.test(def))).toBe(true);
  });
});
