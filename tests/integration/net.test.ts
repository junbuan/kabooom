import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { getBillsDashboard } from '../../src/lib/bills/read';
import { listNetBalances, userKey } from '../../src/lib/bills/net';
import { closeBill, markPaid } from '../../src/lib/bills/settle';
import type { SessionUser } from '../../src/lib/session';

/** Netting across bills and events (review #21): shown, never applied. */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const member = (participantId: string) => `member:${participantId}`;
/** An equal split of `total`, closed: everyone Going but the payer owes the payer their share. */
async function equalBill(payer: SessionUser, eventId: string, total: string): Promise<string> {
  const billId = await billFor(t.db, payer, eventId, { splitMode: 'equal', total });
  await closeBill(t.db, payer, billId);
  return billId;
}

describe('across events', () => {
  it('sets what two people owe each other on different bills against each other, for both of them', async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const first = await eventWithMembers(t.db, aina, [fariq], 'Steamboat');
    const second = await eventWithMembers(t.db, fariq, [aina], 'Karaoke');
    await equalBill(aina, first.eventId, '100.00');   // Fariq owes Aina RM 50.00
    await equalBill(fariq, second.eventId, '60.00');  // Aina owes Fariq RM 30.00

    const expected = [{
      fromKey: userKey(fariq.id), fromName: 'Fariq', toKey: userKey(aina.id), toName: 'Aina', netSen: 2000, owesSen: 5000, owedSen: 3000,
    }];
    expect(await listNetBalances(t.db, aina)).toEqual(expected);
    expect(await listNetBalances(t.db, fariq)).toEqual(expected);
    // Someone who is not in either has nothing to net.
    expect(await listNetBalances(t.db, mei)).toEqual([]);
  });

  it('has nothing to net while a debt runs only one way, and once one side is paid', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const first = await eventWithMembers(t.db, aina, [fariq], 'Steamboat');
    const second = await eventWithMembers(t.db, fariq, [aina], 'Karaoke');
    const one = await equalBill(aina, first.eventId, '100.00');
    expect(await listNetBalances(t.db, aina)).toEqual([]);
    await equalBill(fariq, second.eventId, '60.00');
    expect(await listNetBalances(t.db, aina)).toHaveLength(1);
    // Fariq pays Aina back for the first bill: what is left runs one way again.
    await markPaid(t.db, aina, one, member(first.pid(fariq)));
    expect(await listNetBalances(t.db, aina)).toEqual([]);
  });

  it('calls them square when each owes the other the same', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const first = await eventWithMembers(t.db, aina, [fariq], 'Steamboat');
    const second = await eventWithMembers(t.db, fariq, [aina], 'Karaoke');
    await equalBill(aina, first.eventId, '80.00');
    await equalBill(fariq, second.eventId, '80.00');
    expect(await listNetBalances(t.db, aina)).toMatchObject([{ netSen: 0, owesSen: 4000, owedSen: 4000 }]);
  });

  it('does not change a single share: each is still owed on its own bill', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const first = await eventWithMembers(t.db, aina, [fariq], 'Steamboat');
    const second = await eventWithMembers(t.db, fariq, [aina], 'Karaoke');
    await equalBill(aina, first.eventId, '100.00');
    await equalBill(fariq, second.eventId, '60.00');
    await listNetBalances(t.db, aina);
    const dashboard = await getBillsDashboard(t.db, aina, first.eventId);
    expect(dashboard.debts).toMatchObject([{ debtor: 'Fariq', payer: 'Aina', amountSen: 5000 }]);
    expect(dashboard.owedToYouSen).toBe(5000);
  });
});

describe("on an event's Bills page", () => {
  it('sets the debts within the event against each other, for anyone in it', async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei], 'Steamboat');
    await equalBill(aina, eventId, '90.00');   // Fariq and Mei each owe Aina RM 30.00
    await equalBill(fariq, eventId, '60.00');  // Aina and Mei each owe Fariq RM 20.00

    const asMei = await getBillsDashboard(t.db, mei, eventId);
    expect(asMei.youKey).toBe(pid(mei));
    expect(asMei.netted).toEqual([{
      fromKey: pid(fariq), fromName: 'Fariq', toKey: pid(aina), toName: 'Aina', netSen: 1000, owesSen: 3000, owedSen: 2000,
    }]);
    // Mei owes both of them, and is owed by neither: nothing of hers nets.
    expect(asMei.netted.some(pair => pair.fromKey === pid(mei) || pair.toKey === pid(mei))).toBe(false);
    expect((await getBillsDashboard(t.db, aina, eventId)).netted).toEqual(asMei.netted);
  });

  it('is empty when nobody owes anybody both ways', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq], 'Steamboat');
    await equalBill(aina, eventId, '100.00');
    expect((await getBillsDashboard(t.db, fariq, eventId)).netted).toEqual([]);
  });
});
