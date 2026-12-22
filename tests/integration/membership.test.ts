import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers, participantOf } from './helpers/people';
import { refusal } from './helpers/rules';
import { activity, bills, eventDateOptions, eventDateVotes, events, participants } from '../../src/lib/db/schema';
import { RuleError } from '../../src/lib/errors';
import { getEventForUser, listEventsForUser, requireMember, setAnswer } from '../../src/lib/events';
import { addDateOption, getDateVote, setCanMake } from '../../src/lib/date-vote';
import { enterMealFor, markNotOnBill } from '../../src/lib/bills/write';
import { closeBill, confirmPaid, markIPaid, markPaid } from '../../src/lib/bills/settle';
import { getBillForUser, listBillsForEvent, listPendingBills } from '../../src/lib/bills/read';
import { newId, newInviteToken } from '../../src/lib/ids';
import { MAX_PEOPLE, inviteByEmail, openInvite, type InviteDeps } from '../../src/lib/invites';
import { joinByLink, openJoinLink } from '../../src/lib/join-links';
import { createCaptureMailer, readCaptured } from '../../src/lib/mail/capture';
import { leaveEvent, removeDeclinedAfterDate, removeMember } from '../../src/lib/membership';
import type { SessionUser } from '../../src/lib/session';

/** Leaving an event, being removed by the organiser, and the automatic removal of people who can't go. */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const people = async () => ({
  aina: await addUser(t.db, 'Aina'), fariq: await addUser(t.db, 'Fariq'), mei: await addUser(t.db, 'Mei'), sam: await addUser(t.db, 'Sam'),
});
const member = (participantId: string) => `member:${participantId}`;
const tokenOf = async (eventId: string) => (await t.db.select({ token: events.joinToken }).from(events).where(eq(events.id, eventId)))[0].token;
const linesFor = async (person: SessionUser) => (await t.db.select().from(activity).where(eq(activity.userId, person.id))).map(row => row.kind);

/** An equal-split bill paid by Aina and closed, so each person who is Going owes a share. */
async function closedBill(eventId: string, payer: SessionUser) {
  const billId = await billFor(t.db, payer, eventId, { splitMode: 'equal', total: '90.00' });
  await closeBill(t.db, payer, billId);
  return billId;
}

describe('leaving an event', () => {
  it('takes you out of the event, its lists and its counts, and tells you and the organiser', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    await leaveEvent(t.db, mei, eventId);

    await expect(requireMember(t.db, mei, eventId)).rejects.toMatchObject({ kind: 'not_found' });
    await expect(getEventForUser(t.db, mei, eventId)).rejects.toMatchObject({ kind: 'not_found' });
    const lists = await listEventsForUser(t.db, mei);
    expect([...lists.upcoming, ...lists.invitations, ...lists.past].map(e => e.id)).not.toContain(eventId);

    const view = await getEventForUser(t.db, fariq, eventId);
    expect(view.members.map(m => m.name)).toEqual(['Aina', 'Fariq']);
    expect((await listEventsForUser(t.db, fariq)).upcoming.find(e => e.id === eventId)?.memberCount).toBe(2);

    expect(await linesFor(mei)).toContain('left_event');
    expect(await linesFor(aina)).toContain('left_event');
    expect(await linesFor(fariq)).not.toContain('left_event');
  });

  it("keeps the row, so what's already recorded stays", async () => {
    const { aina, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [mei]);
    await leaveEvent(t.db, mei, eventId);
    const row = await participantOf(t.db, eventId, mei);
    expect(row).toMatchObject({ answer: 'going', leftReason: 'left' });
    expect(row.leftAt).toBeInstanceOf(Date);
  });

  it("won't let the organiser leave, or someone who isn't in the event", async () => {
    const { aina, mei, sam } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [mei]);
    expect(await refusal(leaveEvent(t.db, aina, eventId))).toMatchObject({ kind: 'conflict' });
    expect((await refusal(leaveEvent(t.db, sam, eventId))).kind).toBe('not_found');
    // Leaving twice: the second time they're no longer in it.
    await leaveEvent(t.db, mei, eventId);
    expect((await refusal(leaveEvent(t.db, mei, eventId))).kind).toBe('not_found');
  });

  it('takes your ticks off the date vote', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const { id: optionId } = await addDateOption(t.db, aina, eventId, { startDate: '2027-02-06', startTime: '', endDate: '', endTime: '' });
    await setCanMake(t.db, mei, eventId, optionId, true);
    await setCanMake(t.db, fariq, eventId, optionId, true);
    await leaveEvent(t.db, mei, eventId);
    expect((await getDateVote(t.db, fariq, eventId))!.options[0].names).toEqual(['Fariq']);
    expect(await t.db.select().from(eventDateVotes)).toHaveLength(1);
  });

  it('lets someone who said Maybe or Can\'t go leave too', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    await setAnswer(t.db, fariq, eventId, 'maybe');
    await setAnswer(t.db, mei, eventId, 'declined');
    await leaveEvent(t.db, fariq, eventId);
    await leaveEvent(t.db, mei, eventId);
    expect((await getEventForUser(t.db, aina, eventId)).members.map(m => m.name)).toEqual(['Aina']);
  });
});

describe('leaving while money is unsettled', () => {
  it('is refused while you are still on a bill that is open', async () => {
    const { aina, fariq } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq]);
    const billId = await billFor(t.db, aina, eventId);
    await enterMealFor(t.db, aina, billId, pid(fariq), '40');
    expect(await refusal(leaveEvent(t.db, fariq, eventId))).toMatchObject({ kind: 'conflict' });
    expect(await refusal(removeMember(t.db, aina, eventId, pid(fariq)))).toMatchObject({ kind: 'conflict' });
    // Marked as not on the bill, they're free to go.
    await markNotOnBill(t.db, aina, billId, member(pid(fariq)));
    await leaveEvent(t.db, fariq, eventId);
  });

  it("is refused for the payer of an open bill: nobody else could close it", async () => {
    const { aina, fariq } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    await billFor(t.db, fariq, eventId);
    expect(await refusal(leaveEvent(t.db, fariq, eventId))).toMatchObject({ kind: 'conflict' });
  });

  it("doesn't hold someone Going with no entry on an open bill: leaving takes them off it just as saying Maybe does", async () => {
    const { aina, fariq, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '90.00' });
    // An open bill lists the people Going and anyone with an entry (spec §6.2.4), and nothing is owed on it until it closes.
    const listed = async () => (await getBillForUser(t.db, aina, billId)).people.map(p => p.name);
    expect(await listed()).toEqual(['Aina', 'Fariq', 'Mei']);
    await setAnswer(t.db, fariq, eventId, 'maybe');
    expect(await listed()).toEqual(['Aina', 'Mei']);
    await leaveEvent(t.db, mei, eventId);
    expect(await listed()).toEqual(['Aina']);
  });

  it('lets the organiser remove someone Going with no entry on a by-meal bill, which then stops waiting for them', async () => {
    const { aina, fariq } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq]);
    const billId = await billFor(t.db, aina, eventId);
    expect((await getBillForUser(t.db, aina, billId)).peopleLeft).toBe(2);
    await removeMember(t.db, aina, eventId, pid(fariq));
    expect((await getBillForUser(t.db, aina, billId)).peopleLeft).toBe(1);
  });

  it("doesn't hold someone who isn't Going and has no entry: an open bill doesn't list them", async () => {
    const { aina, fariq, mei } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '90.00' });
    await setAnswer(t.db, fariq, eventId, 'maybe');
    await setAnswer(t.db, mei, eventId, 'declined');
    await leaveEvent(t.db, fariq, eventId);
    await removeMember(t.db, aina, eventId, pid(mei));
    expect((await getEventForUser(t.db, aina, eventId)).members.map(m => m.name)).toEqual(['Aina']);
  });

  it('is refused while you owe on a closed bill, and allowed once the payer has confirmed it', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const billId = await closedBill(eventId, aina);
    expect(await refusal(leaveEvent(t.db, fariq, eventId))).toMatchObject({ kind: 'conflict' });
    await markIPaid(t.db, fariq, billId);
    // Saying you paid isn't being paid.
    expect(await refusal(leaveEvent(t.db, fariq, eventId))).toMatchObject({ kind: 'conflict' });
    await confirmPaid(t.db, aina, billId, member(pid(fariq)));
    await leaveEvent(t.db, fariq, eventId);
    expect((await refusal(requireMember(t.db, fariq, eventId))).kind).toBe('not_found');
  });

  it('is refused for the payer while others still owe them', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    await closedBill(eventId, fariq);
    expect(await refusal(removeMember(t.db, aina, eventId, pid(fariq)))).toMatchObject({ kind: 'conflict' });
  });

  it('leaves a settled bill showing everyone, the person who left included', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const billId = await closedBill(eventId, fariq);
    await markIPaid(t.db, aina, billId);
    await confirmPaid(t.db, fariq, billId, member(pid(aina)));
    await markIPaid(t.db, mei, billId);
    await confirmPaid(t.db, fariq, billId, member(pid(mei)));
    await leaveEvent(t.db, fariq, eventId);
    await leaveEvent(t.db, mei, eventId);

    const bill = await getBillForUser(t.db, aina, billId);
    expect(bill.payer.name).toBe('Fariq');
    expect(bill.people.map(p => p.name)).toEqual(['Aina', 'Fariq', 'Mei']);
    expect(bill.people.every(p => p.share?.paymentStatus === 'paid')).toBe(true);
    // Mei is out of the event, so can't be chosen as a payer. Fariq stays a choice because they paid this bill:
    // without them the Edit form would quietly hand the bill to someone else.
    expect(bill.members.map(m => m.name)).toEqual(['Aina', 'Fariq']);
    await expect(getBillForUser(t.db, fariq, billId)).rejects.toMatchObject({ kind: 'not_found' });
    expect((await listPendingBills(t.db, fariq)).bills).toEqual([]);
  });
});

describe('leaving at the same moment as something else in the event', () => {
  // Locks are the risk here, not the outcome: each probe below holds a row the way a real change would, then writes an
  // Activity line (which names the event), while the rule under test needs that same row. If they waited on each other
  // Postgres would end one of them with "deadlock detected".
  const untilSomeoneWaits = async () => {
    // Up to 20 seconds: on a loaded machine (the whole suite at once) the rule under test can be slow to start, and what is
    // being checked is the order of the locks, not how fast it begins.
    for (let tries = 0; tries < 400; tries += 1) {
      const { rows } = await t.pool.query("select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' limit 1");
      if (rows.length > 0) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error('Nothing ever waited on a lock');
  };
  // A rule may be refused (that's a RuleError); anything else, such as Postgres ending it, fails with its own message.
  const noDeadlock = (outcome: PromiseSettledResult<unknown>) => {
    if (outcome.status === 'fulfilled') return;
    const reason = outcome.reason as { cause?: { message?: string }; message?: string };
    expect(outcome.reason instanceof RuleError ? 'refused' : reason.cause?.message ?? reason.message).toBe('refused');
  };

  it("doesn't deadlock with a bill being changed", async () => {
    const { aina, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [mei]);
    const billId = await billFor(t.db, aina, eventId);
    let letGo!: () => void;
    const hold = new Promise<void>(resolve => { letGo = resolve; });
    let holding!: () => void;
    const held = new Promise<void>(resolve => { holding = resolve; });
    // Someone closing the bill: it holds the bill's row, then writes a line about it.
    const billChange = t.db.transaction(async tx => {
      await tx.select({ id: bills.id }).from(bills).where(eq(bills.id, billId)).for('update');
      holding();
      await hold;
      await tx.insert(activity).values({ userId: aina.id, eventId, billId, kind: 'bill_closed', details: {} });
    });
    // Leaving starts only once the bill is held: started alongside, on a slow machine it could take the row first and nothing
    // would ever wait, which is a different test.
    await Promise.race([held, billChange]);
    const leaving = leaveEvent(t.db, mei, eventId);
    const outcomes = Promise.allSettled([billChange, leaving]);
    // Whatever happens, the bill is let go of: a test that fails must not leave a transaction open for the clean-up to wait on.
    try {
      await untilSomeoneWaits();
    } finally {
      letGo();
    }
    const [changed, left] = await outcomes;
    expect(changed.status).toBe('fulfilled');
    // Mei is on the bill, so she is told to wait: a refusal, never a deadlock.
    noDeadlock(left);
  });

  it("doesn't deadlock with the person changing their answer", async () => {
    const { aina, mei } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [mei]);
    await setAnswer(t.db, mei, eventId, 'declined');
    let letGo!: () => void;
    const hold = new Promise<void>(resolve => { letGo = resolve; });
    let holding!: () => void;
    const held = new Promise<void>(resolve => { holding = resolve; });
    // Someone answering: it holds their row, then writes a line about it (as setAnswer does).
    const answering = t.db.transaction(async tx => {
      await tx.select({ id: participants.id }).from(participants).where(eq(participants.id, pid(mei))).for('update');
      holding();
      await hold;
      await tx.insert(activity).values({ userId: aina.id, eventId, kind: 'answered', details: {} });
    });
    // The sweep starts once their row is held, so it has to wait for it.
    await Promise.race([held, answering]);
    const sweeping = removeDeclinedAfterDate(t.db, new Date('2027-01-30T01:00:00Z'));
    const outcomes = Promise.allSettled([answering, sweeping]);
    try {
      await untilSomeoneWaits();
    } finally {
      letGo();
    }
    const [answered, swept] = await outcomes;
    expect(answered.status).toBe('fulfilled');
    noDeadlock(swept);
  });
});

describe('removing someone', () => {
  it('lets the organiser remove a member, and tells both of them', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    await removeMember(t.db, aina, eventId, pid(mei));
    await expect(getEventForUser(t.db, mei, eventId)).rejects.toMatchObject({ kind: 'not_found' });
    expect((await getEventForUser(t.db, fariq, eventId)).members.map(m => m.name)).toEqual(['Aina', 'Fariq']);
    expect(await participantOf(t.db, eventId, mei)).toMatchObject({ leftReason: 'removed' });
    expect(await linesFor(aina)).toContain('removed_from_event');
    expect(await linesFor(mei)).toContain('removed_from_event');
  });

  it('is for the organiser only, and never reaches the organiser, an outsider or an unanswered invitation', async () => {
    const { aina, fariq, mei, sam } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    expect((await refusal(removeMember(t.db, fariq, eventId, pid(mei)))).kind).toBe('forbidden');
    expect((await refusal(removeMember(t.db, sam, eventId, pid(mei)))).kind).toBe('not_found');
    expect(await refusal(removeMember(t.db, aina, eventId, pid(aina)))).toMatchObject({ kind: 'conflict' });
    const other = await eventWithMembers(t.db, aina, [sam]);
    // A person from another event can't be named through this one.
    expect((await refusal(removeMember(t.db, aina, eventId, other.pid(sam)))).kind).toBe('not_found');
    expect((await refusal(removeMember(t.db, aina, eventId, 'nobody'))).kind).toBe('not_found');
  });
});

describe('coming back', () => {
  it('lets someone who left rejoin through the invite link', async () => {
    const { aina, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [mei]);
    const token = await tokenOf(eventId);
    await leaveEvent(t.db, mei, eventId);
    expect(await openJoinLink(t.db, token, mei)).toMatchObject({ kind: 'summary' });
    await joinByLink(t.db, mei, token, 'maybe');
    expect((await getEventForUser(t.db, mei, eventId)).you).toMatchObject({ answer: 'maybe', joined: true });
    expect(await participantOf(t.db, eventId, mei)).toMatchObject({ leftAt: null, leftReason: null });
  });

  it('keeps someone the organiser removed out, even with the link', async () => {
    const { aina, mei } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [mei]);
    const token = await tokenOf(eventId);
    await removeMember(t.db, aina, eventId, pid(mei));
    expect(await openJoinLink(t.db, token, mei)).toEqual({ kind: 'removed' });
    expect((await refusal(joinByLink(t.db, mei, token, 'going'))).kind).toBe('conflict');
    await expect(getEventForUser(t.db, mei, eventId)).rejects.toMatchObject({ kind: 'not_found' });
  });

  it("doesn't count people who left toward the event's limit of 50", async () => {
    const { aina, mei, sam } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [mei]);
    const token = await tokenOf(eventId);
    await leaveEvent(t.db, mei, eventId);
    await joinByLink(t.db, sam, token, 'going');
    expect((await getEventForUser(t.db, aina, eventId)).members.map(m => m.name)).toEqual(['Aina', 'Sam']);
  });
});

describe('inviting someone back by email', () => {
  const tokenIn = (text: string) => /\/invite\/([A-Za-z0-9_-]{43})/.exec(text)?.[1]!;
  let mailDir: string;
  let deps: InviteDeps;
  beforeAll(async () => {
    mailDir = await mkdtemp(join(tmpdir(), 'kabooom-membership-mail-'));
    deps = { db: t.db, mailer: createCaptureMailer(mailDir), baseUrl: 'http://localhost:4329' };
  });
  const lastTokenFor = async (email: string) => tokenIn((await readCaptured(mailDir)).filter(m => m.to === email).at(-1)!.text);

  it('lets the organiser invite back someone who left or was removed, who then answers like anyone invited', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    await removeMember(t.db, aina, eventId, pid(mei));
    await leaveEvent(t.db, fariq, eventId);

    const outcomes = await inviteByEmail(deps, aina, eventId, `${mei.email}, ${fariq.email}`);
    expect(outcomes.map(o => o.result)).toEqual(['invited', 'invited']);
    expect((await readCaptured(mailDir)).map(m => m.to)).toEqual(expect.arrayContaining([mei.email, fariq.email]));
    // Back to an invitation: not a member until they answer.
    expect((await getEventForUser(t.db, mei, eventId)).you).toMatchObject({ answer: 'invited', joined: false });
    await expect(requireMember(t.db, mei, eventId)).rejects.toMatchObject({ kind: 'not_found' });
    await setAnswer(t.db, mei, eventId, 'going');
    await setAnswer(t.db, fariq, eventId, 'maybe');
    expect((await getEventForUser(t.db, aina, eventId)).members.map(m => [m.name, m.answer])).toEqual([['Aina', 'going'], ['Mei', 'going'], ['Fariq', 'maybe']]);
    // They are members again, so inviting them once more says so.
    expect((await inviteByEmail(deps, aina, eventId, mei.email)).map(o => o.result)).toEqual(['already_member']);
  });

  // An invitation again, and not a member until they answer: but what they paid and shared here is still theirs.
  it('keeps the name and the share of someone invited back on the bills they were on', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const billId = await closedBill(eventId, fariq);
    for (const who of [aina, mei]) await markPaid(t.db, fariq, billId, member(pid(who)));
    for (const who of [fariq, mei]) await leaveEvent(t.db, who, eventId);
    const before = await getBillForUser(t.db, aina, billId);

    await inviteByEmail(deps, aina, eventId, `${mei.email}, ${fariq.email}`);
    expect(await getBillForUser(t.db, aina, billId)).toEqual(before);
    expect((await listBillsForEvent(t.db, aina, eventId)).bills[0]).toMatchObject({ payerName: 'Fariq', position: { kind: 'paid' } });
    expect((await getEventForUser(t.db, aina, eventId)).members.map(m => m.name)).toEqual(['Aina']);
  });

  it("brings someone who left back to an unanswered invitation through their old email link, but not someone who was removed", async () => {
    const { aina, fariq, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, []);
    await inviteByEmail(deps, aina, eventId, `${fariq.email}, ${mei.email}`);
    for (const person of [fariq, mei]) {
      expect(await openInvite(t.db, await lastTokenFor(person.email), person)).toMatchObject({ kind: 'ok' });
      await setAnswer(t.db, person, eventId, 'going');
    }
    await leaveEvent(t.db, fariq, eventId);
    await removeMember(t.db, aina, eventId, (await participantOf(t.db, eventId, mei)).id);

    expect(await openInvite(t.db, await lastTokenFor(fariq.email), fariq)).toMatchObject({ kind: 'ok', eventId });
    expect((await getEventForUser(t.db, fariq, eventId)).you).toMatchObject({ answer: 'invited', joined: false });
    expect(await openInvite(t.db, await lastTokenFor(mei.email), mei)).toEqual({ kind: 'invalid' });
    await expect(getEventForUser(t.db, mei, eventId)).rejects.toMatchObject({ kind: 'not_found' });
  });

  it('shows nothing of the event through the old email link of someone who was removed, even signed out', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, []);
    await inviteByEmail(deps, aina, eventId, `${fariq.email}, ${mei.email}`);
    for (const person of [fariq, mei]) {
      await openInvite(t.db, await lastTokenFor(person.email), person);
      await setAnswer(t.db, person, eventId, 'going');
    }
    await removeMember(t.db, aina, eventId, (await participantOf(t.db, eventId, mei)).id);
    await leaveEvent(t.db, fariq, eventId);

    expect(await openInvite(t.db, await lastTokenFor(mei.email), null)).toEqual({ kind: 'invalid' });
    // Someone who left may come back, so their link still says what it is for.
    expect(await openInvite(t.db, await lastTokenFor(fariq.email), null)).toMatchObject({ kind: 'summary' });
  });

  it("doesn't let someone who left back into an event that has filled up since", async () => {
    const { aina, fariq } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, []);
    await inviteByEmail(deps, aina, eventId, fariq.email);
    const token = await lastTokenFor(fariq.email);
    await openInvite(t.db, token, fariq);
    await setAnswer(t.db, fariq, eventId, 'going');
    await leaveEvent(t.db, fariq, eventId);
    // Forty-nine others with the organiser: the event is full.
    const others = Array.from({ length: MAX_PEOPLE - 1 }, (_, i) => ({ id: newId(), eventId, email: `full${i}@example.com`, role: 'guest', answer: 'invited' }));
    await t.db.insert(participants).values(others);

    expect(await openInvite(t.db, token, fariq)).toEqual({ kind: 'full' });
    expect((await participantOf(t.db, eventId, fariq)).leftAt).not.toBeNull();

    // A place comes free, and two people who left open their links at the same moment: one of them gets it.
    const sam = await addUser(t.db, 'Sam');
    await t.db.delete(participants).where(eq(participants.id, others[0].id));
    const samToken = newInviteToken();
    await t.db.insert(participants).values({ id: newId(), eventId, email: sam.email, userId: sam.id, role: 'guest', answer: 'going', leftAt: new Date(), leftReason: 'left', inviteTokenHash: samToken.hash });
    const outcomes = await Promise.all([openInvite(t.db, token, fariq), openInvite(t.db, samToken.token, sam)]);
    expect(outcomes.map(outcome => outcome.kind).sort()).toEqual(['full', 'ok']);
  });

  it('says the same every time when a link is opened several times at once and the last place is theirs', async () => {
    const { aina, fariq } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, []);
    await inviteByEmail(deps, aina, eventId, fariq.email);
    const token = await lastTokenFor(fariq.email);
    await openInvite(t.db, token, fariq);
    await setAnswer(t.db, fariq, eventId, 'going');
    await leaveEvent(t.db, fariq, eventId);
    await t.db.insert(participants).values(Array.from({ length: MAX_PEOPLE - 2 }, (_, i) => ({ id: newId(), eventId, email: `most${i}@example.com`, role: 'guest', answer: 'invited' })));
    const outcomes = await Promise.all(Array.from({ length: 6 }, () => openInvite(t.db, token, fariq)));
    expect(outcomes.map(outcome => outcome.kind)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok', 'ok']);
  });
});

describe("removing people who said they can't go once the date arrives", () => {
  const dateOf = (eventId: string, startsAt: string) => t.db.update(events).set({ startsAt: new Date(startsAt) }).where(eq(events.id, eventId));
  // 5 PM in Malaysia on the day of the event: the 9 AM job has run that morning.
  const DAY = new Date('2027-01-30T01:00:00Z');

  it('removes them on the day, and says so to them and the organiser', async () => {
    const { aina, fariq, mei, sam } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei, sam]);
    await setAnswer(t.db, mei, eventId, 'declined');
    await setAnswer(t.db, sam, eventId, 'maybe');
    expect(await removeDeclinedAfterDate(t.db, new Date('2027-01-29T01:00:00Z'))).toEqual({ removed: 0 });
    expect(await removeDeclinedAfterDate(t.db, DAY)).toEqual({ removed: 1 });

    await expect(getEventForUser(t.db, mei, eventId)).rejects.toMatchObject({ kind: 'not_found' });
    const view = await getEventForUser(t.db, aina, eventId);
    expect(view.members.map(m => [m.name, m.answer])).toEqual([['Aina', 'going'], ['Fariq', 'going'], ['Sam', 'maybe']]);
    expect(await participantOf(t.db, eventId, mei)).toMatchObject({ leftReason: 'auto' });
    expect(await linesFor(mei)).toContain('auto_removed');
    expect(await linesFor(aina)).toContain('auto_removed');
    // Doing it again finds nobody left to remove, and writes nothing more.
    expect(await removeDeclinedAfterDate(t.db, DAY)).toEqual({ removed: 0 });
    expect((await linesFor(aina)).filter(kind => kind === 'auto_removed')).toHaveLength(1);
  });

  it('waits for events whose date is still being voted on, then goes by the date that was picked', async () => {
    const { aina, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [mei]);
    await dateOf(eventId, '2027-01-20T11:00:00Z');
    await setAnswer(t.db, mei, eventId, 'declined');
    const { id: optionId } = await addDateOption(t.db, aina, eventId, { startDate: '2027-03-06', startTime: '', endDate: '', endTime: '' });
    expect(await removeDeclinedAfterDate(t.db, DAY)).toEqual({ removed: 0 });
    // Picking a date later than today ends the vote, and Mei stays until then.
    await t.db.update(events).set({ startsAt: new Date('2027-03-06T00:00:00Z') }).where(eq(events.id, eventId));
    await t.db.delete(eventDateOptions).where(eq(eventDateOptions.id, optionId));
    expect(await removeDeclinedAfterDate(t.db, DAY)).toEqual({ removed: 0 });
    expect(await removeDeclinedAfterDate(t.db, new Date('2027-03-06T01:00:00Z'))).toEqual({ removed: 1 });
  });

  it('keeps them while they still owe or are owed, and removes them once it is settled', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const billId = await closedBill(eventId, aina);
    await setAnswer(t.db, mei, eventId, 'declined');
    expect(await removeDeclinedAfterDate(t.db, DAY)).toEqual({ removed: 0 });
    expect((await getEventForUser(t.db, mei, eventId)).you.answer).toBe('declined');

    await markIPaid(t.db, mei, billId);
    await confirmPaid(t.db, aina, billId, member(pid(mei)));
    expect(await removeDeclinedAfterDate(t.db, DAY)).toEqual({ removed: 1 });
    await expect(getEventForUser(t.db, mei, eventId)).rejects.toMatchObject({ kind: 'not_found' });
    // Fariq still owes, and said nothing: untouched.
    expect((await getEventForUser(t.db, fariq, eventId)).you.answer).toBe('going');
  });

  it('never removes the organiser or anyone who changed their mind', async () => {
    const { aina, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [mei]);
    await setAnswer(t.db, mei, eventId, 'declined');
    await setAnswer(t.db, mei, eventId, 'going');
    expect(await removeDeclinedAfterDate(t.db, DAY)).toEqual({ removed: 0 });
    expect((await getEventForUser(t.db, aina, eventId)).members).toHaveLength(2);
  });

  it('lets someone removed this way come back through the link', async () => {
    const { aina, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [mei]);
    const token = await tokenOf(eventId);
    await setAnswer(t.db, mei, eventId, 'declined');
    await removeDeclinedAfterDate(t.db, DAY);
    await joinByLink(t.db, mei, token, 'going');
    expect((await getEventForUser(t.db, mei, eventId)).you.answer).toBe('going');
  });
});
