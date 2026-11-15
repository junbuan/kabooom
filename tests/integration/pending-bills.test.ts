import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { refusal } from './helpers/rules';
import { participants } from '../../src/lib/db/schema';
import { newId } from '../../src/lib/ids';
import { memberKey } from '../../src/lib/bills/access';
import { enterMeal } from '../../src/lib/bills/write';
import { closeBill, confirmPaid, markIPaid } from '../../src/lib/bills/settle';
import { listPendingBills } from '../../src/lib/bills/read';
import { getEventRecap } from '../../src/lib/recap';
import type { SessionUser } from '../../src/lib/session';

let t: TestDb;
let aina: SessionUser, fariq: SessionUser, mei: SessionUser, sam: SessionUser;
let eventA: string, eventB: string;
let a1: string, a2: string, b1: string;

beforeAll(async () => {
  t = await createTestDb();
  [aina, fariq, mei, sam] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei'), await addUser(t.db, 'Sam')];
  ({ eventId: eventA } = await eventWithMembers(t.db, aina, [fariq, mei]));
  const b = await eventWithMembers(t.db, fariq, [aina], 'Bubble tea run');
  eventB = b.eventId;
  // Aina is only invited to Mamak: its bill isn't hers to sort out.
  const { eventId: eventC } = await eventWithMembers(t.db, fariq, [], 'Mamak');
  await t.db.insert(participants).values({ id: newId(), eventId: eventC, email: aina.email, userId: aina.id, role: 'guest' });
  await billFor(t.db, fariq, eventC, { splitMode: 'equal', total: '12' });

  a1 = await billFor(t.db, aina, eventA);
  await enterMeal(t.db, fariq, a1, '50');
  a2 = await billFor(t.db, aina, eventA, { splitMode: 'equal', total: '90' });
  await closeBill(t.db, aina, a2);
  await markIPaid(t.db, mei, a2);
  b1 = await billFor(t.db, fariq, eventB, { splitMode: 'equal', total: '40' });
  await closeBill(t.db, fariq, b1);
  const b2 = await billFor(t.db, fariq, eventB, { splitMode: 'equal', total: '20' });
  await closeBill(t.db, fariq, b2);
  await markIPaid(t.db, aina, b2);
  await confirmPaid(t.db, fariq, b2, memberKey(b.pid(aina)));
});
afterAll(async () => { await t.drop(); });

describe('bills to sort out', () => {
  it('lists what needs you first, newest first, across your events', async () => {
    const forAina = await listPendingBills(t.db, aina);
    expect(forAina.bills.map(b => [b.id, b.needsYou])).toEqual([[b1, true], [a2, true], [a1, true]]);
    expect(forAina.bills[0]).toMatchObject({ eventId: eventB, eventTitle: 'Bubble tea run', position: { kind: 'owe', amountSen: 2000, payerName: 'Fariq' } });
    expect(forAina.bills[1].position).toEqual({ kind: 'payer_closed', unpaid: 2, toConfirm: 1 });
    expect([forAina.youOweSen, forAina.owedToYouSen]).toEqual([2000, 6000]);

    const forMei = await listPendingBills(t.db, mei);
    expect(forMei.bills.map(b => [b.id, b.needsYou, b.position.kind])).toEqual([[a1, true, 'enter_meal'], [a2, false, 'says_paid']]);
    // Mei said she paid: it's no longer counted as owed, though Aina still counts it until she confirms.
    expect(forMei.youOweSen).toBe(0);

    expect(await listPendingBills(t.db, sam)).toEqual({ bills: [], youOweSen: 0, owedToYouSen: 0 });
  });

  it('sums up one event for its History card', async () => {
    expect(await getEventRecap(t.db, aina, eventA)).toEqual({
      names: ['Aina', 'Fariq', 'Mei'], planExcerpt: '', billCount: 2, spentSen: 27550 + 9000,
      openCount: 1, confirmingCount: 0, youOweSen: 0, owedToYouSen: 6000,
    });
    // Mei said she paid Aina, who hasn't confirmed it yet.
    expect(await getEventRecap(t.db, mei, eventA)).toMatchObject({ confirmingCount: 1, youOweSen: 0, openCount: 1 });
    expect((await refusal(getEventRecap(t.db, sam, eventA))).kind).toBe('not_found');
  });
});
