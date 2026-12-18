import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, eventWithMembers } from './helpers/people';
import { addDateOption, getDateVote, setCanMake } from '../../src/lib/date-vote';
import { emailLog } from '../../src/lib/db/schema';
import { cancelEvent, setAnswer, setMuted } from '../../src/lib/events';
import type { Mailer, MailMessage } from '../../src/lib/mail/mailer';
import { saveProfile } from '../../src/lib/profiles';
import { nudgeVoters, summariseVoteNudge, VOTE_NUDGE_GAP_MS } from '../../src/lib/vote-nudge';

/** While a date is being voted on, the organiser may nudge the people who haven't ticked one: once a day each. */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const now = new Date('2026-11-13T04:00:00Z');
const sent: MailMessage[] = [];
const mailer: Mailer = { kind: 'capture', async send(message) { sent.push(message); } };
const deps = () => ({ db: t.db, mailer, baseUrl: 'https://kabooom.example' });
beforeEach(() => { sent.length = 0; });
const day = (startDate: string) => ({ startDate, startTime: '', endDate: '', endTime: '' });

/** Aina organises; Fariq, Mei and Sam are going; one date is offered and Mei has ticked it. */
async function voting() {
  const [aina, fariq, mei, sam] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei'), await addUser(t.db, 'Sam')];
  const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei, sam]);
  const option = await addDateOption(t.db, aina, eventId, day('2027-02-05'), now);
  await setCanMake(t.db, mei, eventId, option.id, true);
  return { aina, fariq, mei, sam, eventId, option };
}

describe('who has not voted', () => {
  it('names the members going or maybe going who have ticked nothing, and not those who can not go', async () => {
    const { aina, fariq, sam, eventId } = await voting();
    await setAnswer(t.db, sam, eventId, 'declined');
    const vote = (await getDateVote(t.db, aina, eventId))!;
    // Aina has not ticked anything either, and is told so as "you".
    expect(vote.notVoted).toEqual([{ name: 'Aina', isYou: true }, { name: 'Fariq', isYou: false }]);
    expect((await getDateVote(t.db, fariq, eventId))!.notVoted).toEqual([{ name: 'Aina', isYou: false }, { name: 'Fariq', isYou: true }]);
  });
});

describe('nudging the ones who have not voted', () => {
  it('emails each of them, asking them to tick the dates, and not the organiser or those who have voted', async () => {
    const { aina, fariq, sam, eventId } = await voting();
    expect(await nudgeVoters(deps(), aina, eventId, now)).toEqual({ sent: 2, recent: 0 });
    expect(sent.map(m => m.to).sort()).toEqual([fariq.email, sam.email].sort());
    const mail = sent[0];
    expect(mail.subject).toBe('Which dates work for Steamboat Night?');
    expect(mail.text).toContain('Aina is waiting for you to pick the dates that work for Steamboat Night.');
    expect(mail.text).toContain(`Pick your dates: https://kabooom.example/events/${eventId}`);
    // Muting stops these, so the email says how, with a link to the event page's Mute button.
    expect(mail.text).toContain(`Mute this event to stop its emails: https://kabooom.example/events/${eventId}#mute`);
    // Each is written down, as sent.
    const logged = await t.db.select().from(emailLog).where(and(eq(emailLog.kind, 'vote_nudge'), eq(emailLog.sentBy, aina.id)));
    expect(logged.map(row => row.status)).toEqual(['sent', 'sent']);
    expect(logged.every(row => row.sentBy === aina.id && row.participantId !== null)).toBe(true);
  });

  it('is once a day each: a second tap nudges nobody, and a day later nudges again', async () => {
    const { aina, eventId } = await voting();
    await nudgeVoters(deps(), aina, eventId, now);
    sent.length = 0;
    expect(await nudgeVoters(deps(), aina, eventId, new Date(now.getTime() + 60_000))).toEqual({ sent: 0, recent: 2 });
    expect(sent).toEqual([]);
    expect(await nudgeVoters(deps(), aina, eventId, new Date(now.getTime() + VOTE_NUDGE_GAP_MS + 1000))).toEqual({ sent: 2, recent: 0 });
  });

  it('leaves out someone who muted the event, turned notice emails off, or voted since', async () => {
    const { aina, fariq, mei, sam, eventId, option } = await voting();
    await setMuted(t.db, fariq, eventId, true, now);
    await saveProfile(t.db, sam, { payDetails: '', qr: 'keep', autoReminders: true, notices: false });
    expect(await nudgeVoters(deps(), aina, eventId, now)).toEqual({ sent: 0, recent: 0 });
    expect(sent).toEqual([]);
    await setMuted(t.db, fariq, eventId, false, now);
    await setCanMake(t.db, fariq, eventId, option.id, true);
    expect(await nudgeVoters(deps(), aina, eventId, now)).toEqual({ sent: 0, recent: 0 });
    expect(mei.id).toBeTruthy();
  });

  it('counts a failed email as not sent, so the person can be nudged again at once', async () => {
    const { aina, eventId } = await voting();
    const broken: Mailer = { kind: 'capture', async send() { throw new Error('SMTP is down'); } };
    expect(await nudgeVoters({ ...deps(), mailer: broken }, aina, eventId, now)).toEqual({ sent: 0, recent: 0 });
    const logged = await t.db.select().from(emailLog).where(and(eq(emailLog.kind, 'vote_nudge'), eq(emailLog.sentBy, aina.id)));
    expect(logged.map(row => row.status)).toEqual(['failed', 'failed']);
    expect(await nudgeVoters(deps(), aina, eventId, new Date(now.getTime() + 1000))).toEqual({ sent: 2, recent: 0 });
  });

  it('two taps at once nudge each person once', async () => {
    const { aina, eventId } = await voting();
    const results = await Promise.all([nudgeVoters(deps(), aina, eventId, now), nudgeVoters(deps(), aina, eventId, now)]);
    expect(results.map(r => r.sent).sort()).toEqual([0, 2]);
    expect(sent).toHaveLength(2);
  });

  it('is for the organiser, while the vote is open and the event is not cancelled', async () => {
    const { aina, fariq, eventId } = await voting();
    await expect(nudgeVoters(deps(), fariq, eventId, now)).rejects.toMatchObject({ kind: 'forbidden' });
    const stranger = await addUser(t.db, 'Wei');
    await expect(nudgeVoters(deps(), stranger, eventId, now)).rejects.toMatchObject({ kind: 'not_found' });
    // An event with no date vote has nobody to chase for one.
    const plain = await eventWithMembers(t.db, aina, [fariq], 'Plain');
    await expect(nudgeVoters(deps(), aina, plain.eventId, now)).rejects.toMatchObject({ kind: 'conflict', message: 'There is no date vote to nudge.' });
    await cancelEvent(t.db, aina, eventId, now);
    await expect(nudgeVoters(deps(), aina, eventId, now)).rejects.toMatchObject({ kind: 'conflict', message: 'This event was cancelled.' });
    expect(sent).toEqual([]);
  });
});

describe('summariseVoteNudge', () => {
  it('says how it went in one line', () => {
    expect(summariseVoteNudge({ sent: 2, recent: 0 })).toBe('Nudged 2 people.');
    expect(summariseVoteNudge({ sent: 1, recent: 0 })).toBe('Nudged 1 person.');
    expect(summariseVoteNudge({ sent: 2, recent: 1 })).toBe('Nudged 2 people. 1 more was nudged less than a day ago.');
    expect(summariseVoteNudge({ sent: 1, recent: 3 })).toBe('Nudged 1 person. 3 more were nudged less than a day ago.');
    expect(summariseVoteNudge({ sent: 0, recent: 1 })).toBe('That person was nudged less than a day ago. Try again tomorrow.');
    expect(summariseVoteNudge({ sent: 0, recent: 3 })).toBe('All 3 were nudged less than a day ago. Try again tomorrow.');
    expect(summariseVoteNudge({ sent: 0, recent: 0 })).toBe('Everyone has voted, or has asked not to be emailed.');
  });
});
