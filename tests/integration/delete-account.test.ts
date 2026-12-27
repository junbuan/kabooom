import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { count, eq, sql } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers, participantOf } from './helpers/people';
import { refusal } from './helpers/rules';
import { blockersMessage, deleteAccount, deletedEmail, deletionBlockers, FORMER_MEMBER } from '../../src/lib/account-deletion';
import { listActivity, recordActivity } from '../../src/lib/activity';
import { activityText } from '../../src/lib/activity-copy';
import { getBillForUser } from '../../src/lib/bills/read';
import { closeBill, markPaid } from '../../src/lib/bills/settle';
import { addGuest, approveMeal, enterMeal, updateBill } from '../../src/lib/bills/write';
import { account, emailLog, events, participants, profiles, session, user, verification } from '../../src/lib/db/schema';
import { getEventForUser, setAnswer } from '../../src/lib/events';
import { newId } from '../../src/lib/ids';
import { handOverOrganiser } from '../../src/lib/membership';
import { saveProfile } from '../../src/lib/profiles';
import { listUpdates, postUpdate } from '../../src/lib/updates';
import type { SessionUser } from '../../src/lib/session';

/** Deleting an account (review #19): the person goes, and what other people have with them stays whole. */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const now = new Date('2026-11-15T04:00:00Z');
const userRow = async (who: SessionUser) => (await t.db.select().from(user).where(eq(user.id, who.id)))[0];
const eventCount = async (eventId: string) => (await t.db.select({ n: count() }).from(events).where(eq(events.id, eventId)))[0].n;
const member = (participantId: string) => `member:${participantId}`;

/** Signed-in sessions, a Google link, a pending sign-in code, a sent email and pay details: what an active account has. */
async function givenAnActiveAccount(who: SessionUser) {
  await t.db.insert(session).values({ id: newId(), token: `token-${newId()}`, expiresAt: new Date(now.getTime() + 86_400_000), updatedAt: now, userId: who.id });
  await t.db.insert(session).values({ id: newId(), token: `token-${newId()}`, expiresAt: new Date(now.getTime() + 86_400_000), updatedAt: now, userId: who.id });
  await t.db.insert(account).values({ id: newId(), accountId: `google-${newId()}`, providerId: 'google', userId: who.id, updatedAt: now });
  await t.db.insert(verification).values({ id: newId(), identifier: `sign-in-otp-${who.email}`, value: '123456:0', expiresAt: new Date(now.getTime() + 600_000) });
  await t.db.insert(emailLog).values({ kind: 'signin_code', toEmail: who.email, status: 'sent' });
  await saveProfile(t.db, who, { payDetails: 'DuitNow 012-345 6789', qr: 'keep', autoReminders: true, notices: true });
}
const traces = async (who: SessionUser) => ({
  sessions: (await t.db.select({ n: count() }).from(session).where(eq(session.userId, who.id)))[0].n,
  accounts: (await t.db.select({ n: count() }).from(account).where(eq(account.userId, who.id)))[0].n,
  verifications: (await t.db.select({ n: count() }).from(verification).where(sql`position(${who.email} in ${verification.identifier}) > 0`))[0].n,
  emails: (await t.db.select({ n: count() }).from(emailLog).where(eq(emailLog.toEmail, who.email)))[0].n,
  profiles: (await t.db.select({ n: count() }).from(profiles).where(eq(profiles.userId, who.id)))[0].n,
});

describe('deleting an account', () => {
  it('removes the person, and every way of signing in as them', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    await eventWithMembers(t.db, aina, [fariq]);
    await givenAnActiveAccount(fariq);
    expect(await traces(fariq)).toEqual({ sessions: 2, accounts: 1, verifications: 1, emails: 1, profiles: 1 });

    await deleteAccount(t.db, fariq, now);

    expect(await traces(fariq)).toEqual({ sessions: 0, accounts: 0, verifications: 0, emails: 0, profiles: 0 });
    expect(await userRow(fariq)).toMatchObject({ name: FORMER_MEMBER, email: deletedEmail(fariq.id), emailVerified: false, image: null });
    expect(deletedEmail(fariq.id)).toMatch(/@deleted\.invalid$/);
    // The address can be used again, by a new account that has nothing of the old one's.
    const again = await addUser(t.db, 'Fariq again');
    await t.db.update(user).set({ email: fariq.email }).where(eq(user.id, again.id));
    expect((await userRow(again)).email).toBe(fariq.email);
  });

  it('leaves the events they were in, which the organiser hears about as "Former member left"', async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    await setAnswer(t.db, fariq, eventId, 'maybe', now);
    await setAnswer(t.db, fariq, eventId, 'going', now);
    await t.db.insert(participants).values({ id: newId(), eventId: (await eventWithMembers(t.db, mei, [])).eventId, email: fariq.email, userId: fariq.id, role: 'guest', answer: 'invited', sendStatus: 'sent' });

    await deleteAccount(t.db, fariq, now);

    expect(await participantOf(t.db, eventId, fariq)).toMatchObject({ leftReason: 'left', email: deletedEmail(fariq.id) });
    const asAina = await getEventForUser(t.db, aina, eventId, now);
    expect(asAina.members.map(person => person.name)).toEqual(['Aina', 'Mei']);
    // Nothing of his name is left in what the others read.
    for (const who of [aina, mei]) {
      for (const line of (await listActivity(t.db, who)).rows) expect(activityText(line, who.id), `${who.name}: ${line.kind}`).not.toContain('Fariq');
    }
    const left = (await listActivity(t.db, aina)).rows.find(line => line.kind === 'left_event')!;
    expect(activityText(left, aina.id)).toBe('Former member left Steamboat Night.');
    expect((await listActivity(t.db, fariq)).rows).toEqual([]);
  });

  it('keeps a settled bill whole, with the name gone from it', async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    // Two settled bills: one Aina paid, one Fariq paid.
    const painted: string[] = [];
    for (const payer of [aina, fariq]) {
      const billId = await billFor(t.db, payer, eventId, { splitMode: 'equal', total: '90.00' });
      await closeBill(t.db, payer, billId);
      for (const person of [aina, fariq, mei].filter(other => other !== payer)) await markPaid(t.db, payer, billId, member(pid(person)));
      painted.push(billId);
    }
    const before = await getBillForUser(t.db, mei, painted[0]);

    await deleteAccount(t.db, fariq, now);

    const after = await getBillForUser(t.db, mei, painted[0]);
    expect(after.people.map(person => [person.name === 'Fariq' ? FORMER_MEMBER : person.name, person.share?.amountSen, person.share?.paymentStatus]))
      .toEqual(before.people.map(person => [person.name === 'Fariq' ? FORMER_MEMBER : person.name, person.share?.amountSen, person.share?.paymentStatus]));
    expect(after.people.some(person => person.name === 'Fariq')).toBe(false);
    expect(after.people.some(person => person.name === FORMER_MEMBER)).toBe(true);
    // The bill Fariq paid names its payer as the former member, in the bill and in the lines about it.
    const theirs = await getBillForUser(t.db, mei, painted[1]);
    expect(theirs.payer.name).toBe(FORMER_MEMBER);
    for (const line of (await listActivity(t.db, mei)).rows) expect(JSON.stringify(line.details), line.kind).not.toContain('Fariq');
  });

  it("deletes the events they organise on their own, with their invitations and bills, and leaves everyone else's", async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const alone = (await eventWithMembers(t.db, fariq, [], 'Solo trip')).eventId;
    await t.db.insert(participants).values({ id: newId(), eventId: alone, email: 'nobody-yet@example.com', role: 'guest', answer: 'invited', sendStatus: 'sent' });
    const openBill = await billFor(t.db, fariq, alone);
    await enterMeal(t.db, fariq, openBill, '20');
    const others = (await eventWithMembers(t.db, aina, [fariq, mei])).eventId;

    await deleteAccount(t.db, fariq, now);

    expect(await eventCount(alone)).toBe(0);
    expect(await eventCount(others)).toBe(1);
    expect((await t.db.select({ n: count() }).from(participants).where(eq(participants.eventId, alone)))[0].n).toBe(0);
  });

  // The privacy notice says "Former member" stands where the name was: everywhere, not only on the bills.
  it('takes their name off the updates they posted, and keeps what they said', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq]);
    await postUpdate(t.db, aina, eventId, 'Bring a jacket.', now);
    await handOverOrganiser(t.db, aina, eventId, pid(fariq), now);
    await postUpdate(t.db, fariq, eventId, 'Meet at the lobby.', new Date(now.getTime() + 1000));
    await deleteAccount(t.db, aina, now);
    expect((await listUpdates(t.db, eventId)).map(update => [update.authorName, update.body])).toEqual([['Fariq', 'Meet at the lobby.'], [FORMER_MEMBER, 'Bring a jacket.']]);
  });

  it('takes their name out of a line saying who paid a bill changed, and nobody else\'s, even one of the same name', async () => {
    const [aina, bala, namesake] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Bala'), await addUser(t.db, 'Bala')];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [bala, namesake]);
    const billId = await billFor(t.db, bala, eventId, { description: 'Bala' });
    await updateBill(t.db, aina, billId, { payerParticipantId: pid(namesake), description: 'Dinner' });
    await deleteAccount(t.db, bala, now);
    const line = (await listActivity(t.db, aina)).rows.find(row => row.kind === 'bill_edited')!;
    expect(activityText(line, aina.id)).toBe('You changed Dinner: name Bala → Dinner; paid by Former member → Bala.');
  });

  // Lines written before the accounts were noted beside the names hold only the names.
  it('takes it out of older lines too, in the events they were in', async () => {
    const [aina, bala] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Bala')];
    const { eventId } = await eventWithMembers(t.db, aina, [bala]);
    const { eventId: elsewhere } = await eventWithMembers(t.db, aina, []);
    const older = (id: string, changes: { field: string; from: string; to: string }[]) =>
      recordActivity(t.db, { kind: 'bill_edited', eventId: id, actorUserId: aina.id, details: { actorName: 'Aina', changes }, to: [aina.id] }, now);
    await older(eventId, [{ field: 'total', from: 'RM 1.00', to: 'RM 2.00' }, { field: 'payer', from: 'Aina', to: 'Bala' }]);
    await older(elsewhere, [{ field: 'payer', from: 'Aina', to: 'Bala' }]);
    await deleteAccount(t.db, bala, now);
    const changes = (await listActivity(t.db, aina)).rows.filter(row => row.kind === 'bill_edited').map(row => [row.eventId === eventId, row.details.changes]);
    expect(changes).toEqual(expect.arrayContaining([
      [true, [{ field: 'total', from: 'RM 1.00', to: 'RM 2.00' }, { field: 'payer', from: 'Aina', to: FORMER_MEMBER }]],
      [false, [{ field: 'payer', from: 'Aina', to: 'Bala' }]],
    ]));
  });

  it("leaves another person's sign-in code working, even when their address ends with the one that goes", async () => {
    const ann = await addUser(t.db, 'Ann');
    const waiting = `sign-in-otp-jo${ann.email}`;
    await t.db.insert(verification).values({ id: newId(), identifier: waiting, value: '123456:0', expiresAt: new Date(now.getTime() + 600_000) });
    await deleteAccount(t.db, ann, now);
    expect(await t.db.select().from(verification).where(eq(verification.identifier, waiting))).toHaveLength(1);
  });

  it('takes back invitations sent to their address that nobody took', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId } = await eventWithMembers(t.db, aina, []);
    await t.db.insert(participants).values({ id: newId(), eventId, email: fariq.email.toUpperCase(), role: 'guest', answer: 'invited', sendStatus: 'sent' });
    await deleteAccount(t.db, fariq, now);
    expect((await getEventForUser(t.db, aina, eventId, now)).invites).toEqual([]);
  });

  it('has nothing to do with anybody else', async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    await givenAnActiveAccount(mei);
    await deleteAccount(t.db, fariq, now);
    expect(await userRow(mei)).toMatchObject({ name: 'Mei', email: mei.email });
    expect(await traces(mei)).toEqual({ sessions: 2, accounts: 1, verifications: 1, emails: 1, profiles: 1 });
    expect((await getEventForUser(t.db, mei, eventId, now)).members.map(person => person.name)).toEqual(['Aina', 'Mei']);
  });
});

describe('what stops it', () => {
  /** What stands in the person's way, and how many questions it took the database to say so. */
  const lookedUp = async (who: SessionUser) => {
    const asked = vi.spyOn(t.pool, 'query');
    const blockers = await deletionBlockers(t.db, who);
    const questions = asked.mock.calls.length;
    asked.mockRestore();
    return { blockers, questions };
  };

  it('names the events they organise with other people in them, and changes nothing', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq], 'Penang weekend');
    await givenAnActiveAccount(aina);

    expect(await deletionBlockers(t.db, aina)).toEqual({ organising: [{ id: eventId, title: 'Penang weekend' }], money: [] });
    const refused = await refusal(deleteAccount(t.db, aina, now));
    expect(refused).toMatchObject({ kind: 'conflict' });
    expect(refused.message).toBe('You organise "Penang weekend", with other people in it. Hand it over to someone else, or delete it, first.');
    expect(await userRow(aina)).toMatchObject({ name: 'Aina', email: aina.email });
    expect((await traces(aina)).sessions).toBe(2);
    expect(await eventCount(eventId)).toBe(1);

    // Handed over, nothing is left in the way.
    await handOverOrganiser(t.db, aina, eventId, pid(fariq), now);
    expect(await deletionBlockers(t.db, aina)).toEqual({ organising: [], money: [] });
    await deleteAccount(t.db, aina, now);
    expect(await userRow(aina)).toMatchObject({ name: FORMER_MEMBER });
    expect((await getEventForUser(t.db, fariq, eventId, now)).organiserName).toBe('Fariq');
  });

  it('counts a person who left, or who only said Maybe, as not being there only if they left', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    await setAnswer(t.db, fariq, eventId, 'maybe', now);
    expect((await deletionBlockers(t.db, aina)).organising).toHaveLength(1);
    await t.db.update(participants).set({ leftAt: now, leftReason: 'left' }).where(eq(participants.userId, fariq.id));
    expect((await deletionBlockers(t.db, aina)).organising).toHaveLength(0);
  });

  it('refuses while they have a meal on an open bill', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq], 'Hotpot');
    const open = await billFor(t.db, aina, eventId);
    await enterMeal(t.db, fariq, open, '40');
    expect(await deletionBlockers(t.db, fariq)).toEqual({ organising: [], money: [{ id: eventId, title: 'Hotpot' }] });
    expect((await refusal(deleteAccount(t.db, fariq, now))).message)
      .toBe(`You're still on a bill in "Hotpot" that isn't settled. Once it's all paid up, you can delete your account.`);
    expect((await userRow(fariq)).name).toBe('Fariq');
  });

  it('refuses while they owe on a closed bill, and allows it once the payer has marked them paid', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq], 'Hotpot');
    const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '60.00' });
    await closeBill(t.db, aina, billId);
    expect((await deletionBlockers(t.db, fariq)).money).toEqual([{ id: eventId, title: 'Hotpot' }]);
    expect((await refusal(deleteAccount(t.db, fariq, now))).kind).toBe('conflict');
    await markPaid(t.db, aina, billId, member(pid(fariq)));
    expect(await deletionBlockers(t.db, fariq)).toEqual({ organising: [], money: [] });
    await deleteAccount(t.db, fariq, now);
    expect((await userRow(fariq)).name).toBe(FORMER_MEMBER);
  });

  it('refuses while they are owed on a closed bill they paid', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq], 'Hotpot');
    const billId = await billFor(t.db, fariq, eventId, { splitMode: 'equal', total: '60.00' });
    await closeBill(t.db, fariq, billId);
    expect((await refusal(deleteAccount(t.db, fariq, now))).kind).toBe('conflict');
    await markPaid(t.db, fariq, billId, member(pid(aina)));
    await deleteAccount(t.db, fariq, now);
    expect((await userRow(fariq)).name).toBe(FORMER_MEMBER);
  });

  it('refuses an event they organise on their own while someone not on Kabooom still owes on it, then deletes it', async () => {
    const aina = await addUser(t.db, 'Aina');
    const { eventId } = await eventWithMembers(t.db, aina, [], 'Solo dinner');
    const billId = await billFor(t.db, aina, eventId, { total: '100.00' });
    await enterMeal(t.db, aina, billId, '60');
    await addGuest(t.db, aina, billId, 'Uncle Lim', '40');
    const guest = (await getBillForUser(t.db, aina, billId)).people.find(person => person.name === 'Uncle Lim')!;
    await approveMeal(t.db, aina, billId, guest.key, 4000);
    await closeBill(t.db, aina, billId);
    expect(await deletionBlockers(t.db, aina)).toEqual({ organising: [], money: [{ id: eventId, title: 'Solo dinner' }] });
    expect((await refusal(deleteAccount(t.db, aina, now))).kind).toBe('conflict');
    expect(await eventCount(eventId)).toBe(1);

    await markPaid(t.db, aina, billId, guest.key);
    await deleteAccount(t.db, aina, now);
    expect(await eventCount(eventId)).toBe(0);
  });

  it('asks the database no more about someone in many finished events than about someone in two', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    /** An event of Aina's with a bill that's all paid up, and one Fariq organises on their own. */
    const twoFinishedEvents = async () => {
      const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq]);
      const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '60.00' });
      await closeBill(t.db, aina, billId);
      await markPaid(t.db, aina, billId, member(pid(fariq)));
      await eventWithMembers(t.db, fariq, []);
    };
    await twoFinishedEvents();
    const before = await lookedUp(fariq);
    expect(before.blockers).toEqual({ organising: [], money: [] });
    for (let more = 0; more < 4; more += 1) await twoFinishedEvents();
    expect(await lookedUp(fariq)).toEqual(before);
  });

  it('asks no more about someone with money in many events than about someone with money in one, and names them by date', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    /** Two events of Aina's with an open bill: Fariq has a meal on the dinner's, on that day of June, and no entry on the lunch's. */
    const twoUnfinishedEvents = async (day: number) => {
      const dinner = (await eventWithMembers(t.db, aina, [fariq], `Dinner ${day}`)).eventId;
      await t.db.update(events).set({ startsAt: new Date(Date.UTC(2027, 5, day)) }).where(eq(events.id, dinner));
      await enterMeal(t.db, fariq, await billFor(t.db, aina, dinner), '40');
      await billFor(t.db, aina, (await eventWithMembers(t.db, aina, [fariq], `Lunch ${day}`)).eventId);
    };
    await twoUnfinishedEvents(5);
    const one = await lookedUp(fariq);
    expect(one.blockers.money.map(event => event.title)).toEqual(['Dinner 5']);
    for (const day of [4, 3, 2, 1]) await twoUnfinishedEvents(day);
    const many = await lookedUp(fariq);
    expect(many.blockers.money.map(event => event.title)).toEqual(['Dinner 1', 'Dinner 2', 'Dinner 3', 'Dinner 4', 'Dinner 5']);
    expect(many.questions).toBe(one.questions);
  });

  it('says both things when both are in the way', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const mine = (await eventWithMembers(t.db, aina, [fariq], 'Penang weekend')).eventId;
    const theirs = await eventWithMembers(t.db, fariq, [aina], 'Karaoke');
    const bill = await billFor(t.db, fariq, theirs.eventId, { splitMode: 'equal', total: '60.00' });
    await closeBill(t.db, fariq, bill);
    const blockers = await deletionBlockers(t.db, aina);
    expect(blockers).toEqual({ organising: [{ id: mine, title: 'Penang weekend' }], money: [{ id: theirs.eventId, title: 'Karaoke' }] });
    expect(blockersMessage(blockers)).toBe(
      'You organise "Penang weekend", with other people in it. Hand it over to someone else, or delete it, first. '
      + `You're still on a bill in "Karaoke" that isn't settled. Once it's all paid up, you can delete your account.`,
    );
  });
});
