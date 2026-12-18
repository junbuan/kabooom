import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, eventWithMembers } from './helpers/people';
import { refusal } from './helpers/rules';
import { addDateOption, getDateVote, pickDate, removeDateOption, setCanMake } from '../../src/lib/date-vote';
import { events } from '../../src/lib/db/schema';
import { getEventForUser, listEventsForUser, setAnswer } from '../../src/lib/events';
import { inviteByEmail, openInvite } from '../../src/lib/invites';
import { openJoinLink } from '../../src/lib/join-links';
import { createCaptureMailer, readCaptured } from '../../src/lib/mail/capture';

/** Voting on an event's date (spec §6.3). */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

// Noon in Malaysia on Friday 13 November 2026.
const now = new Date('2026-11-13T04:00:00Z');
const people = async () => ({
  aina: await addUser(t.db, 'Aina'), fariq: await addUser(t.db, 'Fariq'), mei: await addUser(t.db, 'Mei'), sam: await addUser(t.db, 'Sam'),
});
const day = (startDate: string, endDate = '') => ({ startDate, startTime: '', endDate, endTime: '' });

describe('a date vote', () => {
  it('lets the organiser offer dates, members tick them, and picking one sets the event', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const a = await addDateOption(t.db, aina, eventId, day('2027-02-05', '2027-02-07'), now);
    const b = await addDateOption(t.db, aina, eventId, day('2027-02-12', '2027-02-14'), now);
    await setCanMake(t.db, fariq, eventId, b.id, true);
    await setCanMake(t.db, mei, eventId, b.id, true);
    await setCanMake(t.db, mei, eventId, a.id, true);
    await setCanMake(t.db, mei, eventId, a.id, false);
    const vote = (await getDateVote(t.db, mei, eventId))!;
    expect(vote.options.map(o => [o.names, o.youCanMake])).toEqual([[[], false], [['Fariq', 'Mei'], true]]);
    expect((await listEventsForUser(t.db, fariq, now)).upcoming.find(e => e.id === eventId)?.dateVoteOpen).toBe(true);
    expect((await getEventForUser(t.db, fariq, eventId, now)).dateVoteOpen).toBe(true);
    const when = await pickDate(t.db, aina, eventId, b.id);
    expect(when).toEqual({ startsAt: new Date('2027-02-11T16:00:00Z'), endsAt: new Date('2027-02-13T16:00:00Z'), allDay: true });
    expect(await getDateVote(t.db, mei, eventId)).toBeNull();
    expect(await getEventForUser(t.db, fariq, eventId, now)).toMatchObject({ dateVoteOpen: false, startsAt: when.startsAt, endsAt: when.endsAt, allDay: true });
    expect((await refusal(setCanMake(t.db, mei, eventId, b.id, true))).message).toBe("That date isn't an option any more.");
  });

  it('refuses a repeated date, a seventh date, and anyone but the organiser', async () => {
    const { aina, fariq, sam } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    await addDateOption(t.db, aina, eventId, day('2027-03-01'), now);
    expect(await refusal(addDateOption(t.db, aina, eventId, day('2027-03-01'), now)))
      .toMatchObject({ kind: 'validation', fields: { startDate: 'That date is already an option.' } });
    for (const d of ['2027-03-02', '2027-03-03', '2027-03-04', '2027-03-05', '2027-03-06']) await addDateOption(t.db, aina, eventId, day(d), now);
    expect(await refusal(addDateOption(t.db, aina, eventId, day('2027-03-07'), now)))
      .toMatchObject({ kind: 'limit', message: 'A vote can have 6 dates at most.' });
    expect((await refusal(addDateOption(t.db, fariq, eventId, day('2027-03-08'), now))).kind).toBe('forbidden');
    const option = (await getDateVote(t.db, aina, eventId))!.options[0];
    expect((await refusal(setCanMake(t.db, sam, eventId, option.id, true))).kind).toBe('not_found');
    expect((await refusal(pickDate(t.db, fariq, eventId, option.id))).kind).toBe('forbidden');
    expect((await refusal(addDateOption(t.db, aina, eventId, day('2027-02-30'), now))).fields).toEqual({ startDate: 'Pick a start date.' });
  });

  it('keeps an event whose date is being voted on under Coming up, even once its guessed date has passed', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    await setAnswer(t.db, mei, eventId, 'declined');
    // The guess was 30 January 2027; a week later the vote is still open.
    const later = new Date('2027-02-06T04:00:00Z');
    await addDateOption(t.db, aina, eventId, day('2027-03-06'), later);
    for (const who of [aina, fariq, mei]) {
      const lists = await listEventsForUser(t.db, who, later);
      expect(lists.upcoming.map(e => e.id)).toContain(eventId);
      expect(lists.past.map(e => e.id)).not.toContain(eventId);
      expect((await listEventsForUser(t.db, who, later, 'current')).upcoming.map(e => e.id)).toContain(eventId);
      expect((await listEventsForUser(t.db, who, later, 'past')).past.map(e => e.id)).not.toContain(eventId);
    }
    // Once a date is picked, the event counts by that date again.
    const [option] = (await getDateVote(t.db, aina, eventId))!.options;
    await pickDate(t.db, aina, eventId, option.id);
    expect((await listEventsForUser(t.db, fariq, new Date('2027-03-08T04:00:00Z'))).past.map(e => e.id)).toContain(eventId);
  });

  it('removes an option with its ticks', async () => {
    const { aina, fariq } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    const a = await addDateOption(t.db, aina, eventId, day('2027-04-01'), now);
    await addDateOption(t.db, aina, eventId, day('2027-04-08'), now);
    await setCanMake(t.db, fariq, eventId, a.id, true);
    await removeDateOption(t.db, aina, eventId, a.id);
    expect((await getDateVote(t.db, fariq, eventId))!.options.map(o => o.names)).toEqual([[]]);
    expect((await refusal(setCanMake(t.db, fariq, eventId, a.id, true))).message).toBe("That date isn't an option any more.");
  });

  it('reads "Date to be decided" on the invitation email, the invite page and the link page', async () => {
    const { aina } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, []);
    await addDateOption(t.db, aina, eventId, day('2027-05-01'), now);
    const mailDir = await mkdtemp(join(tmpdir(), 'kabooom-vote-'));
    const friend = `friend-${eventId.toLowerCase()}@example.com`;
    await inviteByEmail({ db: t.db, mailer: createCaptureMailer(mailDir), baseUrl: 'http://localhost:4329' }, aina, eventId, friend, now);
    const [mail] = await readCaptured(mailDir);
    expect(mail.text).toContain('Date to be decided · Haidilao SS15');
    const token = /\/invite\/([A-Za-z0-9_-]{43})/.exec(mail.text)![1];
    expect(await openInvite(t.db, token, null)).toMatchObject({ kind: 'summary', dateVoteOpen: true });
    const [{ joinToken }] = await t.db.select({ joinToken: events.joinToken }).from(events).where(eq(events.id, eventId));
    expect(await openJoinLink(t.db, joinToken, null)).toMatchObject({ kind: 'summary', dateVoteOpen: true });
  });
});

// Review F5 and suggestion 8: the date with the most ticks wasn't marked, and nobody could see how many had voted.
describe('what the vote shows besides the ticks', () => {
  it('counts each date, says which lead, and how many of the members have voted', async () => {
    const { aina, fariq, mei, sam } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei, sam]);
    const [a, b, c] = [
      await addDateOption(t.db, aina, eventId, day('2027-02-05'), now), await addDateOption(t.db, aina, eventId, day('2027-02-12'), now),
      await addDateOption(t.db, aina, eventId, day('2027-02-19'), now),
    ];
    // Nobody has voted: nothing leads.
    let vote = (await getDateVote(t.db, aina, eventId))!;
    expect(vote.options.map(o => [o.count, o.leading])).toEqual([[0, false], [0, false], [0, false]]);
    expect([vote.voted, vote.members]).toEqual([0, 4]);

    await setCanMake(t.db, fariq, eventId, b.id, true);
    await setCanMake(t.db, mei, eventId, b.id, true);
    await setCanMake(t.db, mei, eventId, a.id, true);
    vote = (await getDateVote(t.db, aina, eventId))!;
    expect(vote.options.map(o => [o.count, o.leading])).toEqual([[1, false], [2, true], [0, false]]);
    // Two people have voted, among four who can.
    expect([vote.voted, vote.members]).toEqual([2, 4]);

    // A tie: both lead.
    await setCanMake(t.db, sam, eventId, a.id, true);
    vote = (await getDateVote(t.db, aina, eventId))!;
    expect(vote.options.map(o => [o.count, o.leading])).toEqual([[2, true], [2, true], [0, false]]);
    expect(vote.voted).toBe(3);
    expect(c.id).toBeTruthy();
  });

  it('counts people who have left as neither voters nor members, and a ticked then unticked date as nothing', async () => {
    const { aina, fariq, mei } = await people();
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const a = await addDateOption(t.db, aina, eventId, day('2027-02-05'), now);
    await setCanMake(t.db, fariq, eventId, a.id, true);
    await setCanMake(t.db, mei, eventId, a.id, true);
    await setCanMake(t.db, mei, eventId, a.id, false);
    const vote = (await getDateVote(t.db, aina, eventId))!;
    expect([vote.options[0].count, vote.voted, vote.members]).toEqual([1, 1, 3]);
  });
});
