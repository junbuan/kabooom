import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { memberKey } from '../../src/lib/bills/access';
import { closeBill, confirmPaid, markIPaid, reopenBill } from '../../src/lib/bills/settle';
import { enterMeal, markNotOnBill, updateBill } from '../../src/lib/bills/write';
import { addDateOption, setCanMake } from '../../src/lib/date-vote';
import { participants } from '../../src/lib/db/schema';
import { setAnswer } from '../../src/lib/events';
import { newId } from '../../src/lib/ids';
import type { SessionUser } from '../../src/lib/session';
import { todoText } from '../../src/lib/activity-copy';
import { hasTodo, listTodo } from '../../src/lib/todo';

/** Activity's To do (spec §6.5): what's waiting on each person, worked out from how things stand. */

let t: TestDb;
beforeEach(async () => { t = await createTestDb(); });
afterEach(async () => { await t.drop(); });

const now = new Date('2026-11-15T04:00:00Z');
const kinds = async (who: SessionUser) => (await listTodo(t.db, who, now)).map(item => item.kind);
const invite = (eventId: string, who: SessionUser) =>
  t.db.insert(participants).values({ id: newId(), eventId, email: who.email, userId: who.id, role: 'guest', answer: 'invited', sendStatus: 'sent' });
const day = (startDate: string) => ({ startDate, startTime: '', endDate: '', endTime: '' });

describe('To do', () => {
  it('lists what is waiting on each person, in order', async () => {
    const [aina, fariq, mei, junHao, sam] = [
      await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei'), await addUser(t.db, 'Jun Hao'), await addUser(t.db, 'Sam'),
    ];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei, junHao]);
    await invite(eventId, sam);
    // Boba: closed, and Fariq says it's paid, so Aina is to confirm.
    const boba = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '40', description: 'Boba' });
    await markNotOnBill(t.db, aina, boba, memberKey(pid(mei)));
    await markNotOnBill(t.db, aina, boba, memberKey(pid(junHao)));
    await closeBill(t.db, aina, boba);
    await markIPaid(t.db, fariq, boba);
    // Haidilao: open, by meal. Mei's meal waits for approval; Fariq and Jun Hao have nothing entered.
    const haidilao = await billFor(t.db, aina, eventId);
    await enterMeal(t.db, mei, haidilao, '40');
    // Karaoke: open, split equally, so ready to close.
    await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '30', description: 'Karaoke' });
    await addDateOption(t.db, aina, eventId, day('2027-03-06'), now);

    expect(await kinds(sam)).toEqual(['invitation']);
    // Aina paid for Haidilao and has no meal of her own in yet, so it's hers to enter as well.
    expect(await kinds(aina)).toEqual(['confirm', 'approve', 'enter_meal', 'close', 'vote']);
    expect(await kinds(fariq)).toEqual(['enter_meal', 'vote']);
    expect(await kinds(mei)).toEqual(['vote']);
    expect(await kinds(junHao)).toEqual(['enter_meal', 'vote']);

    const ainas = await listTodo(t.db, aina, now);
    expect(ainas[0]).toEqual({ kind: 'confirm', billId: boba, eventId, billDescription: 'Boba', eventTitle: 'Steamboat Night', personKey: memberKey(pid(fariq)), name: 'Fariq', amountSen: 2000 });
    expect(ainas[1]).toEqual({ kind: 'approve', billId: haidilao, eventId, billDescription: 'Haidilao SS15', eventTitle: 'Steamboat Night', personKey: memberKey(pid(mei)), name: 'Mei', mealSen: 4000, currency: 'MYR' });
    expect(ainas[2]).toEqual({ kind: 'enter_meal', billId: haidilao, eventId, billDescription: 'Haidilao SS15', eventTitle: 'Steamboat Night' });
    expect(ainas[3]).toMatchObject({ kind: 'close', billDescription: 'Karaoke' });
    expect(ainas[4]).toEqual({ kind: 'vote', eventId, eventTitle: 'Steamboat Night' });
    expect((await listTodo(t.db, sam, now))[0]).toMatchObject({ kind: 'invitation', event: { id: eventId, title: 'Steamboat Night' } });
    expect((await listTodo(t.db, fariq, now))[0]).toMatchObject({ kind: 'enter_meal', billId: haidilao });
  });

  describe('people put on a bill at the same moment come in the order they were invited', () => {
    const names = ['Fariq', 'Mei', 'Jun Hao', 'Sam', 'Devi'];
    let aina: SessionUser;
    let lastInvitedFirst: SessionUser[];
    let billId: string;
    beforeEach(async () => {
      aina = await addUser(t.db, 'Aina');
      const friends: SessionUser[] = [];
      for (const name of names) friends.push(await addUser(t.db, name));
      lastInvitedFirst = [...friends].reverse();
      const { eventId } = await eventWithMembers(t.db, aina, friends);
      billId = await billFor(t.db, aina, eventId, { splitMode: 'equal' });
      // Closing a bill split equally is what puts everyone on it at once.
      await closeBill(t.db, aina, billId);
    });
    /** Who Aina's To do names, once Postgres has counted its tables: until then it happens to give them in the right order. */
    const named = async () => {
      await t.pool.query('analyze');
      return (await listTodo(t.db, aina, now)).flatMap(item => item.kind === 'confirm' || item.kind === 'approve' ? [item.name] : []);
    };

    it('in payments to confirm', async () => {
      for (const friend of lastInvitedFirst) await markIPaid(t.db, friend, billId);
      expect(await named()).toEqual(names);
    });

    it('in meals to approve', async () => {
      // Reopening the bill leaves everyone on it.
      await reopenBill(t.db, aina, billId);
      await updateBill(t.db, aina, billId, { splitMode: 'by_meal' });
      for (const friend of lastInvitedFirst) await enterMeal(t.db, friend, billId, '40');
      expect(await named()).toEqual(names);
    });
  });

  it('shows Got it to the payer only', async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const billId = await billFor(t.db, mei, eventId, { splitMode: 'equal', total: '30', description: 'Boba' });
    await closeBill(t.db, aina, billId);
    await markIPaid(t.db, fariq, billId);
    expect(await kinds(mei)).toEqual(['confirm']);
    expect(await listTodo(t.db, aina, now)).toEqual([
      { kind: 'owe', billId, eventId, billDescription: 'Boba', eventTitle: 'Steamboat Night', payerName: 'Mei', amountSen: 1000 },
    ]);
  });

  it("asks the payer for their own meal until it's in, unless they're not on the bill", async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq]);
    const billId = await billFor(t.db, fariq, eventId);
    expect(await kinds(fariq)).toEqual(['enter_meal']);
    await enterMeal(t.db, fariq, billId, '60');
    expect(await kinds(fariq)).toEqual([]);
    const other = await billFor(t.db, fariq, eventId, { description: 'Supper' });
    await markNotOnBill(t.db, aina, other, memberKey(pid(fariq)));
    expect(await kinds(fariq)).toEqual([]);
    // Closing a bill split equally gives everyone without an entry a row of their own, and reopening keeps it.
    const reopened = await billFor(t.db, fariq, eventId, { splitMode: 'equal', total: '60', description: 'Boba' });
    await closeBill(t.db, fariq, reopened);
    await reopenBill(t.db, fariq, reopened);
    await updateBill(t.db, fariq, reopened, { description: 'Boba', total: '60', splitMode: 'by_meal', photo: null, removePhoto: false });
    expect(await listTodo(t.db, fariq, now)).toEqual([
      { kind: 'enter_meal', billId: reopened, eventId, billDescription: 'Boba', eventTitle: 'Steamboat Night' },
    ]);
  });

  it('drops a vote once ticked, and an invitation once answered', async () => {
    const [aina, sam] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Sam')];
    const { eventId } = await eventWithMembers(t.db, aina, []);
    await invite(eventId, sam);
    const option = await addDateOption(t.db, aina, eventId, day('2027-03-06'), now);
    expect(await kinds(sam)).toEqual(['invitation']);
    await setAnswer(t.db, sam, eventId, 'going', now);
    expect(await kinds(sam)).toEqual(['vote']);
    await setCanMake(t.db, sam, eventId, option.id, true);
    expect(await kinds(sam)).toEqual([]);
  });
});

describe('To do on a bill in another currency', () => {
  it("says a waiting meal in the bill's currency", async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    const billId = await billFor(t.db, aina, eventId, { description: 'Berghotel', currency: 'CHF', total: '54.50', ringgit: '267.30' });
    await enterMeal(t.db, fariq, billId, '20.00');
    const approve = (await listTodo(t.db, aina, now)).find(item => item.kind === 'approve')!;
    expect(approve).toMatchObject({ kind: 'approve', billId, name: 'Fariq', mealSen: 2000, currency: 'CHF' });
    expect(todoText(approve)).toBe('Fariq entered CHF 20.00 on Berghotel');
  });
});

/**
 * The dot on Activity's icon (review #1). Every page asks for it, so it takes shortcuts, and the one thing it must never do
 * is disagree with the list.
 */
describe('hasTodo', () => {
  /** Whether the list has anything, after checking the dot says the same. */
  const agrees = async (who: SessionUser) => {
    const listed = (await listTodo(t.db, who, now)).length > 0;
    expect(await hasTodo(t.db, who), `the dot for ${who.name}`).toBe(listed);
    return listed;
  };

  it('is off for someone with nothing going on, and for someone in nothing', async () => {
    const [aina, sam] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Sam')];
    expect(await agrees(sam)).toBe(false);
    await eventWithMembers(t.db, aina, []);
    expect(await agrees(aina)).toBe(false);
  });

  it('agrees with the list for everyone in an event with a bit of everything going on', async () => {
    const [aina, fariq, mei, junHao, sam, nobody] = [
      await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei'), await addUser(t.db, 'Jun Hao'), await addUser(t.db, 'Sam'), await addUser(t.db, 'Nobody'),
    ];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei, junHao]);
    await invite(eventId, sam);
    const boba = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '40', description: 'Boba' });
    await markNotOnBill(t.db, aina, boba, memberKey(pid(mei)));
    await markNotOnBill(t.db, aina, boba, memberKey(pid(junHao)));
    await closeBill(t.db, aina, boba);
    await markIPaid(t.db, fariq, boba);
    const haidilao = await billFor(t.db, aina, eventId);
    await enterMeal(t.db, mei, haidilao, '40');
    await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '30', description: 'Karaoke' });
    await addDateOption(t.db, aina, eventId, day('2027-03-06'), now);
    for (const who of [aina, fariq, mei, junHao, sam]) expect(await agrees(who)).toBe(true);
    expect(await agrees(nobody)).toBe(false);
  });

  it.each([
    ['an invitation', 'invitation'],
    ['a date to tick', 'vote'],
    ['a meal to approve', 'approve'],
    ['a payment to confirm', 'confirm'],
    ['money owed', 'owe'],
    ['a meal to enter', 'enter_meal'],
    ['a bill ready to close', 'close'],
  ])('is on for %s, and off once it is dealt with', async (_, kind) => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    const watched = kind === 'invitation' ? await addUser(t.db, 'Sam') : fariq;
    switch (kind) {
      case 'invitation': await invite(eventId, watched); break;
      case 'vote': await addDateOption(t.db, aina, eventId, day('2027-03-06'), now); break;
      case 'approve': {
        // A friend's meal waits for the payer; the payer's own, or the organiser's, is approved as it is entered.
        const bill = await billFor(t.db, aina, eventId);
        await enterMeal(t.db, fariq, bill, '10');
        break;
      }
      case 'confirm': {
        const bill = await billFor(t.db, fariq, eventId, { splitMode: 'equal', total: '20' });
        await closeBill(t.db, fariq, bill);
        await markIPaid(t.db, aina, bill);
        break;
      }
      case 'owe': {
        const bill = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '20' });
        await closeBill(t.db, aina, bill);
        break;
      }
      case 'enter_meal': await billFor(t.db, aina, eventId); break;
      case 'close': await billFor(t.db, fariq, eventId, { splitMode: 'equal', total: '20' }); break;
    }
    // Whoever the thing is for: the list names them, and the dot follows.
    const who = kind === 'approve' ? aina : kind === 'confirm' || kind === 'close' ? fariq : watched;
    expect(await agrees(who), `${kind} is the dot's reason`).toBe(true);
    expect((await listTodo(t.db, who, now)).map(item => item.kind)).toContain(kind);
  });

  it('goes off once everything has been done', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq]);
    const bill = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '20' });
    expect(await agrees(aina)).toBe(true);
    await closeBill(t.db, aina, bill);
    expect(await agrees(fariq)).toBe(true);
    await markIPaid(t.db, fariq, bill);
    expect(await agrees(aina)).toBe(true);
    await confirmPaid(t.db, aina, bill, memberKey(pid(fariq)));
    expect(await agrees(aina)).toBe(false);
    expect(await agrees(fariq)).toBe(false);
  });
});
