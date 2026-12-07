import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { count, eq } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { noDeadlock, someoneAnswering, untilSomeoneWaits } from './helpers/locks';
import { refusal } from './helpers/rules';
import { activity, billPeople, billPhotos, billShares, bills, emailLog, events, participants } from '../../src/lib/db/schema';
import { deleteEvent } from '../../src/lib/events';
import { closeBill, confirmPaid, markIPaid, markPaid } from '../../src/lib/bills/settle';
import { enterMealFor } from '../../src/lib/bills/write';
import type { SessionUser } from '../../src/lib/session';

let t: TestDb;
let aina: SessionUser, fariq: SessionUser, mei: SessionUser, sam: SessionUser;

beforeAll(async () => {
  t = await createTestDb();
  aina = await addUser(t.db, 'Aina');
  fariq = await addUser(t.db, 'Fariq');
  mei = await addUser(t.db, 'Mei');
  sam = await addUser(t.db, 'Sam');
});
afterAll(async () => { await t.drop(); });

const rows = async (table: PgTable, where: SQL | undefined) => (await t.db.select({ n: count() }).from(table).where(where))[0].n;
const member = (participantId: string) => `member:${participantId}`;
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array<number>(64).fill(7)]);
const OWED = 'Money is still owed on a bill here. Settle up first, then delete the event.';

describe('deleting an event', () => {
  it('the organiser deletes an event with everything in it', async () => {
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const open = await billFor(t.db, aina, eventId, { photo: jpeg });
    await enterMealFor(t.db, aina, open, pid(fariq), '50');
    const settled = await billFor(t.db, fariq, eventId, { splitMode: 'equal', total: '30' });
    await closeBill(t.db, fariq, settled);
    for (const who of [aina, mei]) await markPaid(t.db, fariq, settled, member(pid(who)));

    await deleteEvent(t.db, aina, eventId);
    expect(await rows(events, eq(events.id, eventId))).toBe(0);
    expect(await rows(participants, eq(participants.eventId, eventId))).toBe(0);
    expect(await rows(bills, eq(bills.eventId, eventId))).toBe(0);
    for (const billId of [open, settled]) {
      expect(await rows(billPeople, eq(billPeople.billId, billId))).toBe(0);
      expect(await rows(billShares, eq(billShares.billId, billId))).toBe(0);
      expect(await rows(billPhotos, eq(billPhotos.billId, billId))).toBe(0);
    }
  });

  it('only the organiser can, and anyone outside the event is told it does not exist', async () => {
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    expect((await refusal(deleteEvent(t.db, fariq, eventId))).kind).toBe('forbidden');
    expect((await refusal(deleteEvent(t.db, sam, eventId))).kind).toBe('not_found');
    expect((await refusal(deleteEvent(t.db, aina, 'no-such-event'))).kind).toBe('not_found');
    expect(await rows(events, eq(events.id, eventId))).toBe(1);
  });

  it('is refused while money is still owed on a closed bill', async () => {
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '30' });
    await closeBill(t.db, aina, billId);
    expect(await refusal(deleteEvent(t.db, aina, eventId))).toMatchObject({ kind: 'conflict', message: OWED });
    await markPaid(t.db, aina, billId, member(pid(fariq)));
    // "Says they've paid" still counts as owed until the payer confirms it.
    await markIPaid(t.db, mei, billId);
    expect(await refusal(deleteEvent(t.db, aina, eventId))).toMatchObject({ kind: 'conflict', message: OWED });
    await confirmPaid(t.db, aina, billId, member(pid(mei)));
    await deleteEvent(t.db, aina, eventId);
    expect(await rows(events, eq(events.id, eventId))).toBe(0);
  });

  it('keeps the email log, which counts the organiser\'s daily invitations, without the deleted invitations', async () => {
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq]);
    await t.db.insert(emailLog).values({ kind: 'invite', toEmail: fariq.email, sentBy: aina.id, participantId: pid(fariq), status: 'sent' });
    await deleteEvent(t.db, aina, eventId);
    const [logged] = await t.db.select().from(emailLog).where(eq(emailLog.toEmail, fariq.email));
    expect(logged).toMatchObject({ kind: 'invite', sentBy: aina.id, participantId: null });
  });
});

describe('deleting at the same moment as something else in the event', () => {
  // Locks are the risk here, not the outcome (see helpers/locks.ts): each probe below holds a row the way a real change
  // would, then writes an Activity line (which names the event), while deleting needs that same row.
  it("doesn't deadlock with a bill being changed", async () => {
    const { eventId } = await eventWithMembers(t.db, aina, [mei]);
    const billId = await billFor(t.db, mei, eventId);
    let holding!: () => void;
    const holdsBill = new Promise<void>(resolve => { holding = resolve; });
    let letGo!: () => void;
    const hold = new Promise<void>(resolve => { letGo = resolve; });
    // Someone closing the bill: it holds the bill's row, then writes a line about it.
    const billChange = t.db.transaction(async tx => {
      await tx.select({ id: bills.id }).from(bills).where(eq(bills.id, billId)).for('update');
      holding();
      await hold;
      await tx.insert(activity).values({ userId: aina.id, eventId, billId, kind: 'bill_closed', details: {} });
    });
    // The bill is held before the delete starts, so the delete is the one that has to wait for it.
    await Promise.race([holdsBill, billChange]);
    const deleting = deleteEvent(t.db, aina, eventId);
    const outcomes = Promise.allSettled([billChange, deleting]);
    try {
      await untilSomeoneWaits(t);
    } finally {
      letGo();
    }
    const [changed, deleted] = await outcomes;
    noDeadlock(changed);
    noDeadlock(deleted);
    // Nothing is owed, so neither side has a reason to be refused: the line is written and the event goes.
    expect(changed.status).toBe('fulfilled');
    expect(deleted.status).toBe('fulfilled');
    expect(await rows(events, eq(events.id, eventId))).toBe(0);
  });

  it("doesn't deadlock with someone changing their answer", async () => {
    const { eventId, pid } = await eventWithMembers(t.db, aina, [mei]);
    // Mei answering: it holds her row, then writes a line about it. The delete takes her row with the event's.
    const answering = await someoneAnswering(t, { eventId, participantId: pid(mei), userId: mei.id });
    // Her row is held before the delete starts, so the delete is the one that has to wait for it.
    const deleting = deleteEvent(t.db, aina, eventId);
    const outcomes = Promise.allSettled([answering.done, deleting]);
    try {
      await untilSomeoneWaits(t);
    } finally {
      answering.letGo();
    }
    const [answered, deleted] = await outcomes;
    noDeadlock(answered);
    noDeadlock(deleted);
    // Nothing is owed, so neither side has a reason to be refused: the line is written and the event goes.
    expect(answered.status).toBe('fulfilled');
    expect(deleted.status).toBe('fulfilled');
    expect(await rows(events, eq(events.id, eventId))).toBe(0);
  });
});
