import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { deletionBlockers } from '../../src/lib/account-deletion';
import { listNetBalances } from '../../src/lib/bills/net';
import { listPendingBills } from '../../src/lib/bills/read';
import { closeBill } from '../../src/lib/bills/settle';
import type { Db } from '../../src/lib/db/client';
import { listEventsForUser } from '../../src/lib/events';
import type { SessionUser } from '../../src/lib/session';
import { hasTodo, listTodo } from '../../src/lib/todo';

/**
 * What a page asks about one person is answered from that person's own events. A question that doesn't start there still gives the right
 * answer, but reads every bill on the site to find it, so each event anybody adds makes everybody's pages a little slower.
 */

let t: TestDb;
let fariq: SessionUser;

/**
 * Two strangers with 10,000 events, each with a meal waiting on an open bill and a payment to confirm on a closed one. It takes that
 * many: while a table is small, Postgres reads all of it whatever it is asked, and is right to.
 */
const STRANGERS = `
  insert into "user" (id, name, email, email_verified, updated_at) select 's' || n, 'Stranger', 's' || n || '@example.com', true, now() from generate_series(1, 2) n;
  insert into events (id, host_id, title, location, starts_at) select 'far' || n, 's1', 'Elsewhere', 'Elsewhere', now() from generate_series(1, 10000) n;
  insert into participants (id, event_id, email, user_id, role, answer)
    select e.id || u.id, e.id, u.email, u.id, case u.id when 's1' then 'host' else 'guest' end, 'going' from events e cross join "user" u where e.host_id = 's1' and u.name = 'Stranger';
  insert into bills (id, event_id, payer_participant_id, created_by_participant_id, description, total_sen, status)
    select e.id || status, e.id, e.id || 's1', e.id || 's1', 'Dinner', 6000, status from events e cross join unnest(array['open', 'closed']) status where e.host_id = 's1';
  insert into bill_people (id, bill_id, participant_id, meal_sen, status)
    select b.id || 's2', b.id, b.event_id || 's2', 3000, case b.status when 'open' then 'waiting' else 'approved' end from bills b where b.payer_participant_id like 'far%';
  insert into bill_shares (bill_person_id, bill_id, amount_sen, payment_status)
    select b.id || 's2', b.id, 3000, 'says_paid' from bills b where b.payer_participant_id like 'far%' and b.status = 'closed';
  analyze;`;

beforeAll(async () => {
  t = await createTestDb();
  // Fariq and Aina each owe the other for a dinner, so every question here has something to find.
  const aina = await addUser(t.db, 'Aina');
  fariq = await addUser(t.db, 'Fariq');
  for (const [payer, other] of [[aina, fariq], [fariq, aina]]) {
    const { eventId } = await eventWithMembers(t.db, payer, [other]);
    await closeBill(t.db, payer, await billFor(t.db, payer, eventId, { splitMode: 'equal' }));
  }
  await t.pool.query(STRANGERS);
});
afterAll(async () => { await t.drop(); });

interface PlanNode { 'Relation Name'?: string; 'Actual Rows': number; 'Actual Loops': number; 'Rows Removed by Filter'?: number; Plans?: PlanNode[] }

/** How many rows of each table Postgres goes through to answer what `ask` asks, those it then leaves out included. */
async function rowsRead(ask: () => Promise<unknown>): Promise<Record<string, number>> {
  const spy = vi.spyOn(t.pool, 'query');
  await ask();
  const questions = [...spy.mock.calls] as unknown as [{ text: string }, unknown[]][];
  spy.mockRestore();
  const read: Record<string, number> = {};
  const add = (node: PlanNode) => {
    const table = node['Relation Name'];
    if (table) read[table] = (read[table] ?? 0) + (node['Actual Rows'] + (node['Rows Removed by Filter'] ?? 0)) * node['Actual Loops'];
    node.Plans?.forEach(add);
  };
  for (const [query, values] of questions) {
    const { rows } = await t.pool.query(`explain (analyze, format json) ${query.text}`, values);
    add(rows[0]['QUERY PLAN'][0].Plan);
  }
  return read;
}

describe("on a busy site, a page reads the person's own events only", () => {
  it.each<[string, (db: Db, who: SessionUser) => Promise<unknown>]>([
    ['for the bell', hasTodo],
    ['for the To do list', listTodo],
    ['for the events on Home', listEventsForUser],
    ['for the bills on Home', listPendingBills],
    ['for who owes whom on Home', listNetBalances],
    ['for what stops an account being deleted', deletionBlockers],
  ])('%s', async (_, ask) => {
    const read = await rowsRead(() => ask(t.db, fariq));
    expect(Object.keys(read).length).toBeGreaterThan(0);
    expect(Object.entries(read).filter(([, rows]) => rows > 100)).toEqual([]);
  });
});
