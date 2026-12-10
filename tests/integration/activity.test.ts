import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { sql } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { countUnread, listActivity, markRead, recordActivity, UNREAD_COUNT_CAP } from '../../src/lib/activity';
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

// Notifications: a line is new until its person has seen it, and what they did themselves is never new.
describe('new and seen', () => {
  const line = (to: (string | null)[], actorUserId: string | null, amountSen = 0) =>
    ({ kind: 'auto_reminder' as const, eventId: null, actorUserId, details: { amountSen }, to });

  it("writes what someone did themselves as already read, and what others did as new", async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina Seen'), await addUser(t.db, 'Fariq Seen')];
    await recordActivity(t.db, line([aina.id, fariq.id], aina.id));
    const ainas = (await listActivity(t.db, aina)).rows;
    const fariqs = (await listActivity(t.db, fariq)).rows;
    expect(ainas[0].readAt).toBeInstanceOf(Date);
    expect(fariqs[0].readAt).toBeNull();
    expect(await countUnread(t.db, aina.id)).toBe(0);
    expect(await countUnread(t.db, fariq.id)).toBe(1);
  });

  it("counts only the person's own new lines, and stops at the cap", async () => {
    const [mei, sam] = [await addUser(t.db, 'Mei Count'), await addUser(t.db, 'Sam Count')];
    await recordActivity(t.db, line([sam.id], null));
    for (let i = 0; i < UNREAD_COUNT_CAP + 5; i++) await recordActivity(t.db, line([mei.id], null, i));
    expect(await countUnread(t.db, sam.id)).toBe(1);
    expect(await countUnread(t.db, mei.id)).toBe(UNREAD_COUNT_CAP);
  });

  it('marks the lines in a range as seen, and nobody else\'s', async () => {
    const [jun, ben] = [await addUser(t.db, 'Jun Range'), await addUser(t.db, 'Ben Range')];
    for (let i = 0; i < 5; i++) await recordActivity(t.db, line([jun.id, ben.id], null, i));
    const rows = (await listActivity(t.db, jun)).rows;
    // Lines 1 to 3 of the five, oldest first: the ones in the middle.
    const [newest, , middle, , oldest] = rows.map(row => row.id);
    expect(await markRead(t.db, jun.id, { from: oldest + 1, to: newest - 1 })).toBe(3);
    expect(await countUnread(t.db, jun.id)).toBe(2);
    expect((await listActivity(t.db, jun)).rows.map(row => row.readAt !== null)).toEqual([false, true, true, true, false]);
    // Seeing them again marks nothing more; Ben's are untouched.
    expect(await markRead(t.db, jun.id, { from: oldest + 1, to: newest - 1 })).toBe(0);
    expect(await countUnread(t.db, ben.id)).toBe(5);
    expect(middle).toBeGreaterThan(oldest);
  });

  it('can leave out what the person did themselves', async () => {
    const [kay, lee] = [await addUser(t.db, 'Kay Own'), await addUser(t.db, 'Lee Own')];
    await recordActivity(t.db, line([kay.id], kay.id, 1));
    await recordActivity(t.db, line([kay.id], lee.id, 2));
    await recordActivity(t.db, line([kay.id], null, 3));
    const all = await listActivity(t.db, kay);
    const others = await listActivity(t.db, kay, { othersOnly: true });
    expect(all.rows.map(row => row.details.amountSen)).toEqual([3, 2, 1]);
    expect(others.rows.map(row => row.details.amountSen)).toEqual([3, 2]);
  });

  it('keeps the unread lines in an index of their own', async () => {
    const { rows } = await t.db.execute<{ indexdef: string }>(sql`select indexdef from pg_indexes where tablename = 'activity'`);
    expect(rows.some(row => /\(user_id\) WHERE \(read_at IS NULL\)/i.test(row.indexdef))).toBe(true);
  });
});

