import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { count, eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, eventWithMembers } from './helpers/people';
import { noDeadlock, someoneAnswering, untilSomeoneWaits } from './helpers/locks';
import { refusal } from './helpers/rules';
import { emailLog, events, participants } from '../../src/lib/db/schema';
import { getEventForUser } from '../../src/lib/events';
import { newId } from '../../src/lib/ids';
import { inviteByEmail } from '../../src/lib/invites';
import { createCaptureMailer } from '../../src/lib/mail/capture';
import { joinByLink, openJoinLink, resetJoinLink } from '../../src/lib/join-links';

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const people = async () => ({
  aina: await addUser(t.db, 'Aina'), fariq: await addUser(t.db, 'Fariq'), mei: await addUser(t.db, 'Mei'), sam: await addUser(t.db, 'Sam'),
});
const tokenOf = async (eventId: string) => (await t.db.select({ token: events.joinToken }).from(events).where(eq(events.id, eventId)))[0].token;
const rowsIn = async (eventId: string) => t.db.select().from(participants).where(eq(participants.eventId, eventId));
const fill = (eventId: string, n: number) => t.db.insert(participants).values(
  Array.from({ length: n }, (_, i) => ({ id: newId(), eventId, email: `filler${i}-${eventId.toLowerCase()}@example.com`, role: 'guest' })));

describe('an event\'s invite link', () => {
  it('gives every event its own link', async () => {
    const { aina } = await people();
    const [a, b] = [await eventWithMembers(t.db, aina, []), await eventWithMembers(t.db, aina, [])];
    expect(await tokenOf(a.eventId)).toMatch(/^[0-9a-f]{32}$/);
    expect(await tokenOf(a.eventId)).not.toBe(await tokenOf(b.eventId));
  });

  it('shows only the basics before joining, and sends a member straight in', async () => {
    const { aina, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, []);
    const token = await tokenOf(eventId);
    expect(await openJoinLink(t.db, token, null)).toEqual({
      kind: 'summary', title: 'Steamboat Night', place: 'Haidilao SS15', hostName: 'Aina',
      when: { startsAt: new Date('2027-01-30T11:00:00Z'), endsAt: null, allDay: false }, dateVoteOpen: false, going: 1,
    });
    expect(await openJoinLink(t.db, token, aina)).toEqual({ kind: 'member', eventId });
    expect(await openJoinLink(t.db, 'nope', mei)).toEqual({ kind: 'invalid' });
  });

  // The summary says how many are going, as a number and never names, so a signed-out visitor sees the event is real and alive.
  it('counts who is going on the summary: Going only, and nobody who has left', async () => {
    const { aina, mei, fariq } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [mei, fariq]);
    const token = await tokenOf(eventId);
    expect(await openJoinLink(t.db, token, null)).toMatchObject({ kind: 'summary', going: 3 });
    await t.db.update(participants).set({ answer: 'maybe' }).where(eq(participants.id, pid(mei)));
    expect(await openJoinLink(t.db, token, null)).toMatchObject({ going: 2 });
    await t.db.update(participants).set({ leftAt: new Date(), leftReason: 'left' }).where(eq(participants.id, pid(fariq)));
    expect(await openJoinLink(t.db, token, null)).toMatchObject({ going: 1 });
    expect(JSON.stringify(await openJoinLink(t.db, token, null))).not.toContain('Fariq');
  });

  it('adds a newcomer as a joined guest once, however many times they tap, without sending email', async () => {
    const { aina, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, []);
    const token = await tokenOf(eventId);
    const emails = async () => (await t.db.select({ n: count() }).from(emailLog))[0].n;
    const before = await emails();
    await Promise.all([joinByLink(t.db, mei, token, 'going'), joinByLink(t.db, mei, token, 'going')]);
    const mine = (await rowsIn(eventId)).filter(r => r.userId === mei.id);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ role: 'guest', answer: 'going', email: mei.email.toLowerCase() });
    expect(await joinByLink(t.db, mei, token, 'going')).toEqual({ eventId });
    expect(await emails()).toBe(before);
    expect((await getEventForUser(t.db, mei, eventId)).joinToken).toBeNull();
    expect((await getEventForUser(t.db, aina, eventId)).joinToken).toBe(token);
  });

  it('uses an invitation already sent to the person', async () => {
    const { aina, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, []);
    await t.db.insert(participants).values({ id: newId(), eventId, email: mei.email.toLowerCase(), role: 'guest' });
    await joinByLink(t.db, mei, await tokenOf(eventId), 'maybe');
    const rows = await rowsIn(eventId);
    expect(rows).toHaveLength(2);
    expect(rows.find(r => r.email === mei.email.toLowerCase())).toMatchObject({ userId: mei.id, answer: 'maybe' });
  });

  it("leaves the organiser going, whatever a post through the link says", async () => {
    const { aina } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, []);
    expect(await joinByLink(t.db, aina, await tokenOf(eventId), 'declined')).toEqual({ eventId });
    expect((await rowsIn(eventId))[0]).toMatchObject({ userId: aina.id, role: 'host', answer: 'going' });
  });

  it('stops at 50 people, but lets someone already invited in', async () => {
    const { aina, mei, sam } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, []);
    await t.db.insert(participants).values({ id: newId(), eventId, email: sam.email.toLowerCase(), userId: sam.id, role: 'guest' });
    await fill(eventId, 48);
    const token = await tokenOf(eventId);
    expect(await openJoinLink(t.db, token, mei)).toEqual({ kind: 'full' });
    expect(await refusal(joinByLink(t.db, mei, token, 'going'))).toMatchObject({ kind: 'limit', message: 'This event is full.' });
    await joinByLink(t.db, sam, token, 'going');
    expect((await rowsIn(eventId)).find(r => r.userId === sam.id)?.answer).toBe('going');
  });

  it('lets only one of two newcomers take the last place', async () => {
    const { aina, mei, sam } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, []);
    await fill(eventId, 48);
    const token = await tokenOf(eventId);
    const results = await Promise.allSettled([joinByLink(t.db, mei, token, 'going'), joinByLink(t.db, sam, token, 'going')]);
    expect(results.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await rowsIn(eventId)).toHaveLength(50);
  });

  it('keeps an email invitation and a link join from both taking the last place', async () => {
    const deps = { db: t.db, mailer: createCaptureMailer(await mkdtemp(join(tmpdir(), 'kabooom-race-'))), baseUrl: 'http://localhost:4329' };
    for (let round = 0; round < 5; round++) {
      const { aina, mei } = await people();
      const { eventId } = await eventWithMembers(t.db, aina, []);
      await fill(eventId, 48);
      await Promise.allSettled([
        inviteByEmail(deps, aina, eventId, `friend-${round}-${eventId.toLowerCase()}@example.com`),
        joinByLink(t.db, mei, await tokenOf(eventId), 'going'),
      ]);
      expect(await rowsIn(eventId)).toHaveLength(50);
    }
  });

  it('resets the link: the old one stops working; only the organiser may', async () => {
    const { aina, fariq, mei, sam } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    const old = await tokenOf(eventId);
    expect((await refusal(resetJoinLink(t.db, fariq, eventId))).kind).toBe('forbidden');
    expect((await refusal(resetJoinLink(t.db, sam, eventId))).kind).toBe('not_found');
    await resetJoinLink(t.db, aina, eventId);
    expect(await tokenOf(eventId)).not.toBe(old);
    expect(await openJoinLink(t.db, old, null)).toEqual({ kind: 'invalid' });
    expect((await refusal(joinByLink(t.db, mei, old, 'going'))).kind).toBe('not_found');
  });
});

describe('joining at the same moment as something else in the event', () => {
  // Locks are the risk here, not the outcome (see helpers/locks.ts): the probe holds a row the way a real change would,
  // then writes an Activity line (which names the event), while joining needs that same row.
  it("doesn't deadlock with someone changing their answer", async () => {
    const { aina, mei } = await people();
    const { eventId, pid } = await eventWithMembers(t.db, aina, [mei]);
    const token = await tokenOf(eventId);
    // Mei answering: it holds her row, then writes a line about it. Joining again with another answer changes that row.
    const answering = await someoneAnswering(t, { eventId, participantId: pid(mei), userId: mei.id });
    // Her row is held before the join starts, so the join is the one that has to wait for it.
    const joining = joinByLink(t.db, mei, token, 'maybe');
    const outcomes = Promise.allSettled([answering.done, joining]);
    try {
      await untilSomeoneWaits(t);
    } finally {
      answering.letGo();
    }
    const [answered, joined] = await outcomes;
    noDeadlock(answered);
    noDeadlock(joined);
    // Neither side has a reason to be refused: the line is written and her answer is the one from the link.
    expect(answered.status).toBe('fulfilled');
    expect(joined.status).toBe('fulfilled');
    expect((await rowsIn(eventId)).find(r => r.userId === mei.id)?.answer).toBe('maybe');
  });
});
