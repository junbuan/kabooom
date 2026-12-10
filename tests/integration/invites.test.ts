import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { createTestAuth } from './helpers/auth';
import { addUser, eventWithMembers, participantOf } from './helpers/people';
import { refusal } from './helpers/rules';
import { createCaptureMailer, readCaptured } from '../../src/lib/mail/capture';
import { billPeople, emailLog, participants } from '../../src/lib/db/schema';
import { cancelEvent, createEvent, getEventForUser, setAnswer } from '../../src/lib/events';
import { billFor } from './helpers/people';
import { hashToken, newId } from '../../src/lib/ids';
import { INVITES_PER_DAY, inviteByEmail, linkInvitesForUser, nudgeUnanswered, openInvite, removeInvite, retryInvite, splitAddresses, type InviteDeps } from '../../src/lib/invites';

let t: Awaited<ReturnType<typeof createTestAuth>>;
let deps: InviteDeps;
beforeEach(async () => {
  t = await createTestAuth();
  deps = { db: t.db, mailer: createCaptureMailer(t.mailDir), baseUrl: 'http://localhost:4329' };
});
afterEach(async () => { await t.cleanup(); });

const details = { title: 'Steamboat Night', startDate: '2027-01-30', startTime: '19:00', place: 'Haidilao SS15' };
const tokenIn = (text: string) => /\/invite\/([A-Za-z0-9_-]{43})/.exec(text)?.[1];
const rowFor = async (eventId: string, email: string) =>
  (await t.db.select().from(participants).where(and(eq(participants.eventId, eventId), eq(participants.email, email))))[0];
const results = (outcomes: { result: string }[]) => outcomes.map(o => o.result);

async function organiserWithEvent() {
  const aina = await addUser(t.db, 'Aina');
  const { id } = await createEvent(t.db, aina, details);
  return { aina, eventId: id };
}

/** The link token in the newest invitation emailed to an address. */
async function invitedToken(email: string) {
  const mail = (await readCaptured(t.mailDir)).filter(m => m.to === email).at(-1)!;
  return tokenIn(mail.text)!;
}

it('splits a pasted list of addresses', () =>
  expect(splitAddresses('A@x.com, b@x.com\n c@x.com  a@x.com')).toEqual(['a@x.com', 'b@x.com', 'c@x.com']));

describe('inviting by email', () => {
  it('reports an outcome for each address and emails a working link', async () => {
    const { aina, eventId } = await organiserWithEvent();
    expect(results(await inviteByEmail(deps, aina, eventId, 'new@example.com'))).toEqual(['invited']);
    expect(results(await inviteByEmail(deps, aina, eventId, `new@example.com, ${aina.email}, not-an-email`)))
      .toEqual(['already_invited', 'already_member', 'invalid']);
    const mails = await readCaptured(t.mailDir);
    expect(mails.map(m => m.to)).toEqual(['new@example.com']);
    expect(mails[0].subject).toBe('Aina invited you to Steamboat Night');
    const row = await rowFor(eventId, 'new@example.com');
    expect(row).toMatchObject({ role: 'guest', answer: 'invited', sendStatus: 'sent', userId: null });
    expect(hashToken(tokenIn(mails[0].text)!)).toBe(row.inviteTokenHash);
  });

  it('refuses more than 20 addresses at once', async () => {
    const { aina, eventId } = await organiserWithEvent();
    const many = Array.from({ length: 21 }, (_, i) => `p${i}@example.com`).join(' ');
    await expect(inviteByEmail(deps, aina, eventId, many)).rejects.toMatchObject({ kind: 'validation', message: 'Invite up to 20 people at a time.' });
  });

  it('stops at 50 people', async () => {
    const { aina, eventId } = await organiserWithEvent();
    await t.db.insert(participants).values(Array.from({ length: 48 }, (_, i) => ({ id: newId(), eventId, email: `g${i}@example.com`, role: 'guest' })));
    expect(results(await inviteByEmail(deps, aina, eventId, 'one@example.com two@example.com'))).toEqual(['invited', 'limit']);
  });

  it('stops at 100 invitation emails a day', async () => {
    const { aina, eventId } = await organiserWithEvent();
    await t.db.insert(emailLog).values(Array.from({ length: 100 }, (_, i) => ({ kind: 'invite', toEmail: `g${i}@example.com`, sentBy: aina.id, status: 'sent' })));
    expect(results(await inviteByEmail(deps, aina, eventId, 'late@example.com'))).toEqual(['limit']);
  });

  it('attaches an existing account at once and still emails it', async () => {
    const { aina, eventId } = await organiserWithEvent();
    const mei = await addUser(t.db, 'Mei');
    await inviteByEmail(deps, aina, eventId, mei.email);
    expect(await rowFor(eventId, mei.email)).toMatchObject({ userId: mei.id, answer: 'invited' });
    expect((await readCaptured(t.mailDir)).map(m => m.to)).toEqual([mei.email]);
  });

  it('lets only the organiser invite', async () => {
    const aina = await addUser(t.db, 'Aina');
    const [fariq, sam] = [await addUser(t.db, 'Fariq'), await addUser(t.db, 'Sam')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    await expect(inviteByEmail(deps, fariq, eventId, 'x@example.com')).rejects.toMatchObject({ kind: 'forbidden' });
    await expect(inviteByEmail(deps, sam, eventId, 'x@example.com')).rejects.toMatchObject({ kind: 'not_found' });
  });

  it('can retry a failed email with a new link', async () => {
    const { aina, eventId } = await organiserWithEvent();
    const capture = createCaptureMailer(t.mailDir);
    const flaky = { kind: 'capture' as const, send: vi.fn().mockRejectedValueOnce(new Error('smtp down')).mockImplementation(m => capture.send(m)) };
    const flakyDeps = { ...deps, mailer: flaky };
    expect(results(await inviteByEmail(flakyDeps, aina, eventId, 'x@example.com'))).toEqual(['invited']);
    const failed = await rowFor(eventId, 'x@example.com');
    expect(failed.sendStatus).toBe('failed');
    expect(await t.db.select().from(emailLog).where(eq(emailLog.participantId, failed.id))).toMatchObject([{ kind: 'invite', status: 'failed', error: 'smtp down' }]);

    await retryInvite(flakyDeps, aina, eventId, failed.id);
    const retried = await rowFor(eventId, 'x@example.com');
    expect(retried.sendStatus).toBe('sent');
    expect(retried.inviteTokenHash).not.toBe(failed.inviteTokenHash);
    // Sent just now: it can't go again for ten minutes (review F6).
    await expect(retryInvite(flakyDeps, aina, eventId, failed.id))
      .rejects.toMatchObject({ kind: 'conflict', message: 'You sent this a moment ago. You can send it again in 10 minutes.' });
  });

  it("won't send an invitation again to someone who has answered, even Maybe", async () => {
    const { aina, eventId } = await organiserWithEvent();
    const mei = await addUser(t.db, 'Mei');
    const failing = { kind: 'capture' as const, send: vi.fn().mockRejectedValue(new Error('smtp down')) };
    expect(results(await inviteByEmail({ ...deps, mailer: failing }, aina, eventId, mei.email))).toEqual(['invited']);
    await setAnswer(t.db, mei, eventId, 'maybe');
    const row = await rowFor(eventId, mei.email);
    expect(row).toMatchObject({ answer: 'maybe', sendStatus: 'failed' });
    expect((await refusal(retryInvite(deps, aina, eventId, row.id))).kind).toBe('not_found');
    expect(await readCaptured(t.mailDir)).toHaveLength(0);
  });
});

describe('opening an invitation link', () => {
  it('handles every case in Phase 1 §7.2', async () => {
    const { aina, eventId } = await organiserWithEvent();
    const [fariq, sam, mei] = [await addUser(t.db, 'Fariq'), await addUser(t.db, 'Sam'), await addUser(t.db, 'Mei')];
    await inviteByEmail(deps, aina, eventId, 'fariq.uni@example.com mei.work@example.com');
    const fariqToken = await invitedToken('fariq.uni@example.com');

    expect(await openInvite(t.db, 'not-a-real-token', null)).toEqual({ kind: 'invalid' });
    expect(await openInvite(t.db, fariqToken, null)).toMatchObject({ kind: 'summary', title: 'Steamboat Night', place: 'Haidilao SS15', hostName: 'Aina', going: 1 });

    expect(await openInvite(t.db, fariqToken, fariq)).toEqual({ kind: 'ok', eventId });
    // Opening attaches the invitation; answering happens on the event page (spec §6.2.2).
    expect(await rowFor(eventId, 'fariq.uni@example.com')).toMatchObject({ userId: fariq.id, answer: 'invited' });
    expect(await openInvite(t.db, fariqToken, fariq)).toEqual({ kind: 'ok', eventId });
    expect(await openInvite(t.db, fariqToken, sam)).toEqual({ kind: 'used' });

    // Mei is already in the event through their own address; the invitation to their work address is tidied away.
    await t.db.insert(participants).values({ id: newId(), eventId, email: mei.email, userId: mei.id, role: 'guest', answer: 'going' });
    expect(await openInvite(t.db, await invitedToken('mei.work@example.com'), mei)).toEqual({ kind: 'ok', eventId });
    expect(await rowFor(eventId, 'mei.work@example.com')).toBeUndefined();
  });

  it('lets only one of two people opening the same link at once in', async () => {
    const { aina, eventId } = await organiserWithEvent();
    const [fariq, sam] = [await addUser(t.db, 'Fariq'), await addUser(t.db, 'Sam')];
    await inviteByEmail(deps, aina, eventId, 'shared@example.com');
    const token = await invitedToken('shared@example.com');
    const outcomes = await Promise.all([openInvite(t.db, token, fariq), openInvite(t.db, token, sam)]);
    expect(outcomes.map(o => o.kind).sort()).toEqual(['ok', 'used']);
  });

  it('attaches an invitation opened by its own person, who then answers on the event page', async () => {
    const { aina, eventId } = await organiserWithEvent();
    const mei = await addUser(t.db, 'Mei');
    await inviteByEmail(deps, aina, eventId, mei.email);
    await openInvite(t.db, await invitedToken(mei.email), mei);
    expect((await participantOf(t.db, eventId, mei)).answer).toBe('invited');
  });

  it("keeps an emailed invitation from changing an answer already given", async () => {
    const { aina, eventId } = await organiserWithEvent();
    const mei = await addUser(t.db, 'Mei');
    await inviteByEmail(deps, aina, eventId, mei.email);
    const token = await invitedToken(mei.email);
    await openInvite(t.db, token, mei);
    await setAnswer(t.db, mei, eventId, 'declined');
    expect(await openInvite(t.db, token, mei)).toEqual({ kind: 'ok', eventId });
    expect((await participantOf(t.db, eventId, mei)).answer).toBe('declined');
  });
});

describe('linking invitations to an account', () => {
  it('attaches invitations sent to the address, and tidies away duplicates', async () => {
    const { eventId } = await organiserWithEvent();
    const mei = await addUser(t.db, 'Mei');
    await t.db.insert(participants).values({ id: newId(), eventId, email: mei.email, role: 'guest' });
    // In a second event Mei is already in through a link sent to another address, so an invitation to their own address there is spare.
    const second = await organiserWithEvent();
    await t.db.insert(participants).values({ id: newId(), eventId: second.eventId, email: 'forwarded@example.com', userId: mei.id, role: 'guest', answer: 'going' });
    await t.db.insert(participants).values({ id: newId(), eventId: second.eventId, email: mei.email, role: 'guest' });
    await linkInvitesForUser(t.db, mei.id);
    expect(await rowFor(eventId, mei.email)).toMatchObject({ userId: mei.id, answer: 'invited' });
    expect(await rowFor(second.eventId, mei.email)).toBeUndefined();
    expect(await rowFor(second.eventId, 'forwarded@example.com')).toMatchObject({ userId: mei.id, answer: 'going' });
  });

  it('happens on every sign-in', async () => {
    const { aina, eventId } = await organiserWithEvent();
    await inviteByEmail(deps, aina, eventId, 'new@example.com');
    await t.request('/email-otp/send-verification-otp', { email: 'new@example.com', type: 'sign-in' });
    const res = await t.request('/sign-in/email-otp', { email: 'new@example.com', otp: await t.codeFor('new@example.com') });
    const userId = (await res.json()).user.id as string;
    expect(await rowFor(eventId, 'new@example.com')).toMatchObject({ userId, answer: 'invited' });
  });
});

const later = (minutes: number) => new Date(Date.now() + minutes * 60_000);
/** Makes an invitation look as though it went out `minutes` ago. */
const sentAgo = (id: string, minutes: number) => t.db.update(participants).set({ lastSentAt: later(-minutes) }).where(eq(participants.id, id));

// Review F6: pending invitations could not be sent again or taken back; the list said "Sent" and nothing more.
describe('sending an invitation again', () => {
  it('is allowed once it went out ten minutes ago, with a new link that replaces the old one', async () => {
    const { aina, eventId } = await organiserWithEvent();
    await inviteByEmail(deps, aina, eventId, 'x@example.com');
    const first = await rowFor(eventId, 'x@example.com');
    const firstToken = await invitedToken('x@example.com');
    await retryInvite(deps, aina, eventId, first.id, later(11));
    const again = await rowFor(eventId, 'x@example.com');
    expect(again.inviteTokenHash).not.toBe(first.inviteTokenHash);
    expect((await readCaptured(t.mailDir)).filter(m => m.to === 'x@example.com')).toHaveLength(2);
    expect(await openInvite(t.db, firstToken, null)).toEqual({ kind: 'invalid' });
    expect((await openInvite(t.db, await invitedToken('x@example.com'), null)).kind).toBe('summary');
    expect(await t.db.select().from(emailLog).where(eq(emailLog.participantId, first.id))).toHaveLength(2);
  });

  it('is refused sooner, saying how long to wait', async () => {
    const { aina, eventId } = await organiserWithEvent();
    await inviteByEmail(deps, aina, eventId, 'x@example.com');
    const row = await rowFor(eventId, 'x@example.com');
    await sentAgo(row.id, 4);
    const refused = await refusal(retryInvite(deps, aina, eventId, row.id));
    expect([refused.kind, refused.message]).toEqual(['conflict', 'You sent this a moment ago. You can send it again in 6 minutes.']);
    await sentAgo(row.id, 9.5);
    expect((await refusal(retryInvite(deps, aina, eventId, row.id))).message).toBe('You sent this a moment ago. You can send it again in 1 minute.');
    expect(await readCaptured(t.mailDir)).toHaveLength(1);
  });

  it('sends once when it is tapped twice at once', async () => {
    const { aina, eventId } = await organiserWithEvent();
    const failing = { kind: 'capture' as const, send: vi.fn().mockRejectedValue(new Error('smtp down')) };
    await inviteByEmail({ ...deps, mailer: failing }, aina, eventId, 'x@example.com');
    const row = await rowFor(eventId, 'x@example.com');
    const outcomes = await Promise.allSettled([retryInvite(deps, aina, eventId, row.id), retryInvite(deps, aina, eventId, row.id)]);
    expect(outcomes.filter(outcome => outcome.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.filter(outcome => outcome.status === 'rejected')).toHaveLength(1);
    expect((await readCaptured(t.mailDir)).filter(m => m.to === 'x@example.com')).toHaveLength(1);
  });

  it('counts toward the 100 invitations a day', async () => {
    const { aina, eventId } = await organiserWithEvent();
    await inviteByEmail(deps, aina, eventId, 'x@example.com');
    const row = await rowFor(eventId, 'x@example.com');
    await t.db.insert(emailLog).values(Array.from({ length: INVITES_PER_DAY }, () => ({ kind: 'invite', toEmail: 'y@example.com', sentBy: aina.id, status: 'sent' })));
    expect((await refusal(retryInvite(deps, aina, eventId, row.id, later(11)))).message).toBe("You've sent 100 invitations today. Try again tomorrow.");
  });

  it('is for the organiser, and for an invitation nobody has answered', async () => {
    const { aina, eventId } = await organiserWithEvent();
    const [fariq, mei] = [await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    await inviteByEmail(deps, aina, eventId, `${fariq.email} ${mei.email}`);
    await setAnswer(t.db, fariq, eventId, 'going');
    const fariqsRow = await rowFor(eventId, fariq.email);
    const meisRow = await rowFor(eventId, mei.email);
    expect((await refusal(retryInvite(deps, aina, eventId, fariqsRow.id, later(11)))).kind).toBe('not_found');
    expect((await refusal(retryInvite(deps, fariq, eventId, meisRow.id, later(11)))).kind).toBe('forbidden');
    await cancelEvent(t.db, aina, eventId);
    expect((await refusal(retryInvite(deps, aina, eventId, meisRow.id, later(11)))).message).toBe('This event was cancelled.');
  });
});

describe('withdrawing an invitation', () => {
  it('takes it off the list and stops its link working', async () => {
    const { aina, eventId } = await organiserWithEvent();
    await inviteByEmail(deps, aina, eventId, 'a@example.com b@example.com');
    const a = await rowFor(eventId, 'a@example.com');
    const token = await invitedToken('a@example.com');
    await removeInvite(t.db, aina, eventId, a.id);
    expect(await rowFor(eventId, 'a@example.com')).toBeUndefined();
    expect(await openInvite(t.db, token, null)).toEqual({ kind: 'invalid' });
    expect((await getEventForUser(t.db, aina, eventId)).invites.map(invite => invite.email)).toEqual(['b@example.com']);
    // The address can be invited again, as new.
    expect(results(await inviteByEmail(deps, aina, eventId, 'a@example.com'))).toEqual(['invited']);
  });

  it('is the organiser\'s, and for an invitation nobody has answered', async () => {
    const { aina, eventId } = await organiserWithEvent();
    const [fariq, mei, sam] = [await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei'), await addUser(t.db, 'Sam')];
    await inviteByEmail(deps, aina, eventId, `${fariq.email} ${mei.email}`);
    await setAnswer(t.db, mei, eventId, 'maybe');
    const fariqsRow = await rowFor(eventId, fariq.email);
    // A member who isn't the organiser may not; someone only invited, or not in the event at all, can't even see it.
    expect((await refusal(removeInvite(t.db, mei, eventId, fariqsRow.id))).kind).toBe('forbidden');
    expect((await refusal(removeInvite(t.db, fariq, eventId, fariqsRow.id))).kind).toBe('not_found');
    expect((await refusal(removeInvite(t.db, sam, eventId, fariqsRow.id))).kind).toBe('not_found');
    // Mei answered, so she is a member: Remove on the member list does that.
    expect((await refusal(removeInvite(t.db, aina, eventId, (await rowFor(eventId, mei.email)).id))).kind).toBe('not_found');
    expect((await refusal(removeInvite(t.db, aina, eventId, (await rowFor(eventId, aina.email)).id))).kind).toBe('not_found');
    expect(await rowFor(eventId, mei.email)).toMatchObject({ answer: 'maybe' });
  });

  it('keeps the row of someone a bill already names, marked as having left, and can invite them again', async () => {
    const { aina, eventId } = await organiserWithEvent();
    const mei = await addUser(t.db, 'Mei');
    const row = { id: newId(), eventId, email: mei.email, userId: mei.id, role: 'guest', answer: 'invited', sendStatus: 'sent' };
    await t.db.insert(participants).values(row);
    const billId = await billFor(t.db, aina, eventId);
    await t.db.insert(billPeople).values({ id: newId(), billId, participantId: row.id, status: 'not_entered' });
    await removeInvite(t.db, aina, eventId, row.id);
    expect(await rowFor(eventId, mei.email)).toMatchObject({ leftReason: 'left', inviteTokenHash: null });
    expect((await getEventForUser(t.db, aina, eventId)).invites).toEqual([]);
    expect(results(await inviteByEmail(deps, aina, eventId, mei.email))).toEqual(['invited']);
    expect(await rowFor(eventId, mei.email)).toMatchObject({ leftAt: null, leftReason: null, answer: 'invited' });
  });
});

describe('nudging everyone who has not answered', () => {
  it('sends each invitation that may go again, and says how many went out too recently', async () => {
    const { aina, eventId } = await organiserWithEvent();
    const mei = await addUser(t.db, 'Mei');
    await inviteByEmail(deps, aina, eventId, 'old@example.com failed@example.com fresh@example.com');
    await inviteByEmail(deps, aina, eventId, mei.email);
    await sentAgo((await rowFor(eventId, 'old@example.com')).id, 11);
    await t.db.update(participants).set({ sendStatus: 'failed' }).where(eq(participants.id, (await rowFor(eventId, 'failed@example.com')).id));
    await setAnswer(t.db, mei, eventId, 'going');
    const before = (await readCaptured(t.mailDir)).length;

    expect(await nudgeUnanswered(deps, aina, eventId)).toEqual({ sent: 2, waiting: 1 });
    const mails = (await readCaptured(t.mailDir)).slice(before).map(mail => mail.to).sort();
    expect(mails).toEqual(['failed@example.com', 'old@example.com']);
    // Straight away again: nothing is due, and all three are waiting.
    expect(await nudgeUnanswered(deps, aina, eventId)).toEqual({ sent: 0, waiting: 3 });
    expect(await readCaptured(t.mailDir)).toHaveLength(before + 2);
  });

  it('sends nothing, and says so, when nobody is waiting', async () => {
    const { aina, eventId } = await organiserWithEvent();
    expect(await nudgeUnanswered(deps, aina, eventId)).toEqual({ sent: 0, waiting: 0 });
  });

  it('stops at the 100 invitations a day, refusing when there are some to send and none left', async () => {
    const { aina, eventId } = await organiserWithEvent();
    await inviteByEmail(deps, aina, eventId, 'old@example.com');
    await sentAgo((await rowFor(eventId, 'old@example.com')).id, 11);
    await t.db.insert(emailLog).values(Array.from({ length: INVITES_PER_DAY }, () => ({ kind: 'invite', toEmail: 'y@example.com', sentBy: aina.id, status: 'sent' })));
    expect((await refusal(nudgeUnanswered(deps, aina, eventId))).message).toBe("You've sent 100 invitations today. Try again tomorrow.");
  });

  it('is the organiser\'s, and not for a cancelled event', async () => {
    const { aina, eventId } = await organiserWithEvent();
    const fariq = await addUser(t.db, 'Fariq');
    await inviteByEmail(deps, aina, eventId, fariq.email);
    await setAnswer(t.db, fariq, eventId, 'going');
    expect((await refusal(nudgeUnanswered(deps, fariq, eventId))).kind).toBe('forbidden');
    await cancelEvent(t.db, aina, eventId);
    expect((await refusal(nudgeUnanswered(deps, aina, eventId))).message).toBe('This event was cancelled.');
  });
});
