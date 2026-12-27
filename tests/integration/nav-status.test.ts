import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { recordActivity } from '../../src/lib/activity';
import { memberKey } from '../../src/lib/bills/access';
import { listPendingBills } from '../../src/lib/bills/read';
import { approveMeal, enterMeal } from '../../src/lib/bills/write';
import { createDb } from '../../src/lib/db/client';
import { navStatus } from '../../src/lib/nav-status';
import { hasTodo, listTodo } from '../../src/lib/todo';

/**
 * The bell in the nav, which every signed-in page draws. What it says is held to the To do list in todo.test.ts; here, that working it
 * out never fails a page and never asks the database for something twice.
 */

let t: TestDb;
beforeEach(async () => { t = await createTestDb(); });
afterEach(async () => { await t.drop(); });

/** The questions put to the database while `run` goes on, less how many rows each asked for. */
async function asked(run: () => Promise<unknown>): Promise<string[]> {
  const spy = vi.spyOn(t.pool, 'query');
  try {
    await run();
    return spy.mock.calls.map(([query]) => (query as unknown as { text: string }).text.replace(/ limit \$\d+$/, ''));
  } finally {
    spy.mockRestore();
  }
}

/** Someone who has done all they can on a bill that is still open, so only the longest look says nothing is waiting on them. */
async function waitingFriend() {
  const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
  const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq]);
  const billId = await billFor(t.db, aina, eventId);
  await enterMeal(t.db, fariq, billId, '40');
  await approveMeal(t.db, aina, billId, memberKey(pid(fariq)), 4000);
  return { aina, fariq, eventId };
}

describe('hasTodo', () => {
  it('asks the database nothing twice, even when it has to look at every bill', async () => {
    const { fariq } = await waitingFriend();
    const questions = await asked(async () => expect(await hasTodo(t.db, fariq)).toBe(false));
    expect(questions.length).toBeGreaterThan(5);
    expect(questions.filter((question, i) => questions.indexOf(question) !== i)).toEqual([]);
  });
});

describe('navStatus', () => {
  it('says whether something is waiting on the person, and how many notifications are new', async () => {
    const { aina, fariq, eventId } = await waitingFriend();
    await recordActivity(t.db, { kind: 'bill_edited', eventId, actorUserId: aina.id, details: { actorName: 'Aina' }, to: [fariq.id] });
    const { unread } = await navStatus(t.db, fariq);
    expect(unread).toBeGreaterThan(0);
    expect(await navStatus(t.db, fariq)).toEqual({ todo: false, unread });
    // Aina's own meal isn't in yet.
    expect(await navStatus(t.db, aina)).toMatchObject({ todo: true });
  });

  it("takes the page's own To do when it reads one, and asks only for the count", async () => {
    const { aina } = await waitingFriend();
    const todo = listTodo(t.db, aina);
    await todo;
    expect(await asked(async () => expect(await navStatus(t.db, aina, { todo })).toMatchObject({ todo: true }))).toHaveLength(1);
    expect(await navStatus(t.db, aina, { todo: Promise.resolve([]) })).toMatchObject({ todo: false });
  });

  it("takes the page's own bills when it reads them, and says the same", async () => {
    const { aina, fariq } = await waitingFriend();
    for (const [who, waiting] of [[aina, true], [fariq, false]] as const) {
      const forBills = await asked(() => listPendingBills(t.db, who));
      const bills = listPendingBills(t.db, who);
      await bills;
      const forBell = await asked(async () => expect(await navStatus(t.db, who, { bills })).toMatchObject({ todo: waiting }));
      expect(forBell.filter(question => forBills.includes(question))).toEqual([]);
    }
  });

  it('is a quiet bell, not a page that fails, when it cannot be worked out', async () => {
    const { fariq } = await waitingFriend();
    const { db: away, pool } = createDb('postgres://nobody:nothing@localhost:1/none');
    expect(await navStatus(away, fariq)).toEqual({ todo: false, unread: 0 });
    await pool.end();
    const { unread } = await navStatus(t.db, fariq);
    expect(await navStatus(t.db, fariq, { todo: Promise.reject(new Error('gone')) })).toEqual({ todo: false, unread });
    expect(await navStatus(t.db, fariq, { bills: Promise.reject(new Error('gone')) })).toEqual({ todo: false, unread });
  });
});
