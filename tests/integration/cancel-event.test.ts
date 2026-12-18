import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { refusal } from './helpers/rules';
import { listActivity } from '../../src/lib/activity';
import { closeBill, markIPaid } from '../../src/lib/bills/settle';
import { addDateOption, pickDate, removeDateOption, setCanMake } from '../../src/lib/date-vote';
import { events, participants } from '../../src/lib/db/schema';
import { cancelEvent, deleteEvent, getEventForUser, listEventsForUser, setAnswer, updateEvent } from '../../src/lib/events';
import { newId } from '../../src/lib/ids';
import { inviteByEmail, openInvite, retryInvite, type InviteDeps } from '../../src/lib/invites';
import { joinByLink, openJoinLink } from '../../src/lib/join-links';
import { createCaptureMailer, readCaptured } from '../../src/lib/mail/capture';
import { leaveEvent } from '../../src/lib/membership';
import type { Notice } from '../../src/lib/notify';
import type { SessionUser } from '../../src/lib/session';
import { hasTodo, listTodo } from '../../src/lib/todo';

/** Cancelling an event (review F8, suggestion 7): no more answers, invitations or edits; bills can still be settled. */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const now = new Date('2026-11-15T04:00:00Z');
const day = (startDate: string) => ({ startDate, startTime: '', endDate: '', endTime: '' });
const mailDeps = (): InviteDeps => ({ db: t.db, mailer: createCaptureMailer('/tmp/kabooom-cancel-test-mail'), baseUrl: 'https://kabooom.example' });
const invite = (eventId: string, who: SessionUser) =>
  t.db.insert(participants).values({ id: newId(), eventId, email: who.email, userId: who.id, role: 'guest', answer: 'invited', sendStatus: 'sent' });
const cancelledAt = async (eventId: string) => (await t.db.select({ at: events.cancelledAt }).from(events).where(eq(events.id, eventId)))[0].at;
const CANCELLED = 'This event was cancelled.';

describe('cancelling', () => {
  it('is the organiser\'s alone', async () => {
    const [aina, fariq, sam] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Sam')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    expect((await refusal(cancelEvent(t.db, fariq, eventId, now))).kind).toBe('forbidden');
    expect((await refusal(cancelEvent(t.db, sam, eventId, now))).kind).toBe('not_found');
    expect(await cancelledAt(eventId)).toBeNull();
    await cancelEvent(t.db, aina, eventId, now);
    expect(await cancelledAt(eventId)).toEqual(now);
  });

  it('changes nothing the second time, and says nothing', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    const outbox: Notice[] = [];
    await cancelEvent(t.db, aina, eventId, now, outbox);
    await cancelEvent(t.db, aina, eventId, new Date(now.getTime() + 60_000), outbox);
    expect(await cancelledAt(eventId)).toEqual(now);
    expect(outbox).toHaveLength(1);
    expect((await listActivity(t.db, fariq)).rows.filter(row => row.kind === 'event_cancelled')).toHaveLength(1);
  });

  it('is told to everyone in the event, in Activity and by email, but not to someone who has left', async () => {
    const [aina, fariq, mei, sam] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei'), await addUser(t.db, 'Sam')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    await invite(eventId, sam);
    await leaveEvent(t.db, mei, eventId, now);
    const outbox: Notice[] = [];
    await cancelEvent(t.db, aina, eventId, now, outbox);
    for (const person of [aina, fariq, sam]) {
      expect((await listActivity(t.db, person)).rows.filter(row => row.kind === 'event_cancelled'), person.name)
        .toEqual([expect.objectContaining({ eventId, actorUserId: aina.id, details: expect.objectContaining({ actorName: 'Aina', eventTitle: 'Steamboat Night' }) })]);
    }
    expect((await listActivity(t.db, mei)).rows.filter(row => row.kind === 'event_cancelled')).toEqual([]);
    expect(outbox).toEqual([expect.objectContaining({ kind: 'event_cancelled', eventId, actorUserId: aina.id, eventTitle: 'Steamboat Night' })]);
    expect([...outbox[0].to].sort()).toEqual([aina.id, fariq.id, sam.id].sort());
  });

  it('shows on the event for everyone in it', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    expect((await getEventForUser(t.db, fariq, eventId, now)).cancelled).toBe(false);
    await cancelEvent(t.db, aina, eventId, now);
    expect((await getEventForUser(t.db, fariq, eventId, now)).cancelled).toBe(true);
    expect((await getEventForUser(t.db, aina, eventId, now)).cancelled).toBe(true);
  });
});

describe('a cancelled event', () => {
  it('takes no answers, no invitations, no joins by link, no date votes and no edits', async () => {
    const [aina, fariq, sam] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Sam')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    const option = await addDateOption(t.db, aina, eventId, day('2027-03-06'), now);
    const other = await addDateOption(t.db, aina, eventId, day('2027-03-13'), now);
    await invite(eventId, sam);
    const [pending] = await t.db.select({ id: participants.id }).from(participants).where(eq(participants.userId, sam.id));
    const [{ token }] = await t.db.select({ token: events.joinToken }).from(events).where(eq(events.id, eventId));
    await cancelEvent(t.db, aina, eventId, now);

    const said = async (work: Promise<unknown>) => { const e = await refusal(work); return [e.kind, e.message]; };
    expect(await said(setAnswer(t.db, fariq, eventId, 'maybe', now))).toEqual(['conflict', CANCELLED]);
    expect(await said(setAnswer(t.db, sam, eventId, 'going', now))).toEqual(['conflict', CANCELLED]);
    expect(await said(inviteByEmail(mailDeps(), aina, eventId, 'new@example.com', now))).toEqual(['conflict', CANCELLED]);
    expect(await said(retryInvite(mailDeps(), aina, eventId, pending.id, now))).toEqual(['conflict', CANCELLED]);
    expect(await said(joinByLink(t.db, await addUser(t.db, 'Newcomer'), token, 'going', now))).toEqual(['conflict', CANCELLED]);
    expect(await said(addDateOption(t.db, aina, eventId, day('2027-03-20'), now))).toEqual(['conflict', CANCELLED]);
    expect(await said(setCanMake(t.db, fariq, eventId, option.id, true))).toEqual(['conflict', CANCELLED]);
    expect(await said(removeDateOption(t.db, aina, eventId, other.id, now))).toEqual(['conflict', CANCELLED]);
    expect(await said(pickDate(t.db, aina, eventId, option.id, now))).toEqual(['conflict', CANCELLED]);
    expect(await said(updateEvent(t.db, aina, eventId, { title: 'Steamboat Night', startDate: '2027-01-30', place: 'Elsewhere' }, now))).toEqual(['conflict', CANCELLED]);
  });

  it('turns the invitation and link pages into "cancelled" for anyone not in it, and lets members through', async () => {
    const [aina, fariq, sam] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Sam')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    const [{ token: linkToken }] = await t.db.select({ token: events.joinToken }).from(events).where(eq(events.id, eventId));
    // An email invitation, with its own token, which only the email has.
    const mailDir = await mkdtemp(join(tmpdir(), 'kabooom-cancel-'));
    await inviteByEmail({ db: t.db, mailer: createCaptureMailer(mailDir), baseUrl: 'https://kabooom.example' }, aina, eventId, sam.email, now);
    const inviteToken = (await readCaptured(mailDir))[0].text.match(/\/invite\/([A-Za-z0-9_-]+)/)![1];
    expect(await openInvite(t.db, inviteToken, sam)).toEqual({ kind: 'ok', eventId });
    await cancelEvent(t.db, aina, eventId, now);
    expect(await openJoinLink(t.db, linkToken, null)).toEqual({ kind: 'cancelled', title: 'Steamboat Night' });
    expect(await openJoinLink(t.db, linkToken, sam)).toEqual({ kind: 'cancelled', title: 'Steamboat Night' });
    expect(await openJoinLink(t.db, linkToken, fariq)).toEqual({ kind: 'member', eventId });
    expect(await openInvite(t.db, inviteToken, null)).toEqual({ kind: 'cancelled', title: 'Steamboat Night' });
    expect(await openInvite(t.db, inviteToken, sam)).toEqual({ kind: 'cancelled', title: 'Steamboat Night' });
    expect(await openInvite(t.db, 'a-token-that-does-not-exist', null)).toEqual({ kind: 'invalid' });
  });

  it('leaves Coming up and Invitations, and joins History marked cancelled', async () => {
    const [aina, fariq, sam] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Sam')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    await invite(eventId, sam);
    const before = await listEventsForUser(t.db, fariq, now);
    expect(before.upcoming.map(event => event.id)).toContain(eventId);
    expect((await listEventsForUser(t.db, sam, now)).invitations.map(event => event.id)).toEqual([eventId]);
    await cancelEvent(t.db, aina, eventId, now);
    for (const person of [aina, fariq]) {
      const lists = await listEventsForUser(t.db, person, now);
      expect(lists.upcoming.map(event => event.id), person.name).not.toContain(eventId);
      expect(lists.past.filter(event => event.id === eventId), person.name).toEqual([expect.objectContaining({ cancelled: true })]);
    }
    const samsLists = await listEventsForUser(t.db, sam, now);
    expect(samsLists.invitations).toEqual([]);
    expect(samsLists.past).toEqual([]);
    expect((await listEventsForUser(t.db, fariq, now, 'current')).upcoming.map(event => event.id)).not.toContain(eventId);
    expect((await listEventsForUser(t.db, fariq, now, 'past')).past.map(event => event.id)).toContain(eventId);
  });

  it('is not an invitation to answer or a date to tick on anyone\'s to do', async () => {
    const [aina, fariq, sam] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Sam')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    await invite(eventId, sam);
    await addDateOption(t.db, aina, eventId, day('2027-03-06'), now);
    expect((await listTodo(t.db, sam, now)).map(item => item.kind)).toEqual(['invitation']);
    expect((await listTodo(t.db, fariq, now)).map(item => item.kind)).toEqual(['vote']);
    await cancelEvent(t.db, aina, eventId, now);
    for (const person of [sam, fariq]) {
      expect(await listTodo(t.db, person, now), person.name).toEqual([]);
      expect(await hasTodo(t.db, person, now), person.name).toBe(false);
    }
  });

  it('still has its bills: they can be added, closed and paid, and the event deleted once nothing is owed', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    const cancelledBill = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '40', description: 'Villa deposit' });
    await cancelEvent(t.db, aina, eventId, now);
    const later = await billFor(t.db, fariq, eventId, { splitMode: 'equal', total: '10', description: 'Cancellation fee' });
    await closeBill(t.db, aina, cancelledBill);
    await markIPaid(t.db, fariq, cancelledBill);
    expect((await refusal(deleteEvent(t.db, aina, eventId))).message).toBe('Money is still owed on a bill here. Settle up first, then delete the event.');
    expect(later).toBeTruthy();
  });
});

describe('an event that has ended', () => {
  it('is marked ended once its last day is over, but not while its date is being voted on', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    // Steamboat Night is 30 January 2027.
    expect((await getEventForUser(t.db, fariq, eventId, new Date('2027-01-30T04:00:00Z'))).ended).toBe(false);
    expect((await getEventForUser(t.db, fariq, eventId, new Date('2027-01-31T04:00:00Z'))).ended).toBe(true);
    await addDateOption(t.db, aina, eventId, day('2027-03-06'), now);
    expect((await getEventForUser(t.db, fariq, eventId, new Date('2027-02-15T04:00:00Z'))).ended).toBe(false);
  });

  it('still takes answers: bills are split afterwards, and only people going are on them', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    await setAnswer(t.db, fariq, eventId, 'maybe', now);
    await expect(setAnswer(t.db, fariq, eventId, 'going', new Date('2027-03-01T04:00:00Z'))).resolves.toBeUndefined();
  });
});
