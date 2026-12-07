import { eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { activity, participants } from '../../../src/lib/db/schema';
import { RuleError } from '../../../src/lib/errors';
import type { TestDb } from './db';

/*
 * For a rule that runs at the same moment as something else in its event. Locks are the risk there, not the outcome: a
 * probe holds a row the way a real change would, then writes an Activity line (which names the event, so it needs a share
 * of the event's row), while the rule under test needs that same row. If they waited on each other Postgres would end
 * one of them with "deadlock detected".
 */

/** Waits until something in the test's database is waiting on a lock: the moment the probe and the rule have met. */
export async function untilSomeoneWaits(t: TestDb): Promise<void> {
  for (let tries = 0; tries < 100; tries += 1) {
    const { rows } = await t.pool.query("select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' limit 1");
    if (rows.length > 0) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('Nothing ever waited on a lock');
}

/** A rule may be refused (that's a RuleError); anything else, such as Postgres ending it, fails with its own message. */
export function noDeadlock(outcome: PromiseSettledResult<unknown>): void {
  if (outcome.status === 'fulfilled') return;
  const reason = outcome.reason as { cause?: { message?: string }; message?: string };
  expect(outcome.reason instanceof RuleError ? 'refused' : reason.cause?.message ?? reason.message).toBe('refused');
}

/**
 * Someone changing their answer, stopped half way: it holds their row, and writes the line about it (to `userId`, naming
 * the event) only once `letGo()` is called. Resolves when the row is held, so a rule started next is the one that has to
 * wait for it. `done` settles when the line is written, or when Postgres ended the transaction.
 *
 * The row is held "for update", the strongest hold there is, so whatever a rule asks of the row waits for it: a change,
 * a delete, or just a share of it for a foreign key.
 */
export async function someoneAnswering(
  t: TestDb,
  person: { participantId: string; eventId: string; userId: string },
): Promise<{ letGo: () => void; done: Promise<void> }> {
  let holding!: () => void;
  const holdsRow = new Promise<void>(resolve => { holding = resolve; });
  let letGo!: () => void;
  const hold = new Promise<void>(resolve => { letGo = resolve; });
  const done = t.db.transaction(async tx => {
    await tx.select({ id: participants.id }).from(participants).where(eq(participants.id, person.participantId)).for('update');
    holding();
    await hold;
    await tx.insert(activity).values({ userId: person.userId, eventId: person.eventId, kind: 'answered', details: {} });
  });
  await Promise.race([holdsRow, done]);
  return { letGo, done };
}
