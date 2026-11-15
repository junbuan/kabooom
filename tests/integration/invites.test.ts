import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { createTestAuth } from './helpers/auth';
import { addUser, eventWithMembers, participantOf } from './helpers/people';
import { refusal } from './helpers/rules';
import { createCaptureMailer, readCaptured } from '../../src/lib/mail/capture';
import { emailLog, events, participants } from '../../src/lib/db/schema';
import { createEvent, setAnswer } from '../../src/lib/events';
import { hashToken, newId } from '../../src/lib/ids';
import { inviteByEmail, linkInvitesForUser, openInvite, retryInvite, splitAddresses, type InviteDeps } from '../../src/lib/invites';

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
    await expect(retryInvite(flakyDeps, aina, eventId, failed.id))
      .rejects.toMatchObject({ kind: 'conflict', message: 'That invitation was sent. Ask them to check their spam folder.' });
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
    expect(await openInvite(t.db, fariqToken, null)).toMatchObject({ kind: 'summary', title: 'Steamboat Night', place: 'Haidilao SS15', hostName: 'Aina' });

    expect(await openInvite(t.db, fariqToken, fariq)).toEqual({ kind: 'ok', eventId });
    // Opening attaches the invitation; answering happens on the event page (spec §6.2.2).
    expect(await rowFor(eventId, 'fariq.uni@example.com')).toMatchObject({ userId: fariq.id, answer: 'invited' });
    expect(await openInvite(t.db, fariqToken, fariq)).toEqual({ kind: 'ok', eventId });
    expect(await openInvite(t.db, fariqToken, sam)).toEqual({ kind: 'used' });

    // Mei is already in the event through their own address; the invitation to their work address is tidied away.
    await t.db.insert(participants).values({ id: newId(), eventId, email: mei.email, userId: mei.id, role: 'guest', answer: 'going' });
    expect(await openInvite(t.db, await invitedToken('mei.work@example.com'), mei)).toEqual({ kind: 'ok', eventId });
    expect(await rowFor(eventId, 'mei.work@example.com')).toBeUndefined();

    await t.db.update(events).set({ cancelledAt: new Date() }).where(eq(events.id, eventId));
    expect(await openInvite(t.db, fariqToken, fariq)).toEqual({ kind: 'cancelled' });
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
