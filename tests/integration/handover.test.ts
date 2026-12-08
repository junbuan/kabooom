import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers, participantOf } from './helpers/people';
import { refusal } from './helpers/rules';
import { listActivity } from '../../src/lib/activity';
import { activityText } from '../../src/lib/activity-copy';
import { deleteBill } from '../../src/lib/bills/write';
import { events, participants } from '../../src/lib/db/schema';
import { cancelEvent, deleteEvent, getEventForUser, setAnswer, updateEvent } from '../../src/lib/events';
import { newId } from '../../src/lib/ids';
import { handOverOrganiser, leaveEvent } from '../../src/lib/membership';
import type { Notice } from '../../src/lib/notify';
import type { SessionUser } from '../../src/lib/session';

/** Handing an event to another member (review #19). */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const now = new Date('2026-11-15T04:00:00Z');
const row = async (eventId: string) => (await t.db.select().from(events).where(eq(events.id, eventId)))[0];
const edit = { title: 'Steamboat Night', startDate: '2027-01-30', startTime: '19:00', place: 'Elsewhere' };

describe('handing over', () => {
  it('makes the other member the organiser, and keeps the old one in as a member who is Going', async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    await handOverOrganiser(t.db, aina, eventId, pid(fariq), now);

    expect((await row(eventId)).hostId).toBe(fariq.id);
    expect(await participantOf(t.db, eventId, aina)).toMatchObject({ role: 'guest', answer: 'going', leftAt: null });
    expect(await participantOf(t.db, eventId, fariq)).toMatchObject({ role: 'host', answer: 'going' });
    expect(await participantOf(t.db, eventId, mei)).toMatchObject({ role: 'guest' });

    const asAina = await getEventForUser(t.db, aina, eventId, now);
    expect(asAina).toMatchObject({ organiserName: 'Fariq', you: { isOrganiser: false, answer: 'going' } });
    expect(asAina.joinToken).toBeNull();
    expect(asAina.invites).toEqual([]);
    const asFariq = await getEventForUser(t.db, fariq, eventId, now);
    expect(asFariq).toMatchObject({ organiserName: 'Fariq', you: { isOrganiser: true } });
    expect(asFariq.joinToken).not.toBeNull();
    // The organiser is still listed first, and is the one marked.
    expect(asFariq.members.filter(member => member.isOrganiser).map(member => member.name)).toEqual(['Fariq']);
  });

  it('moves what only the organiser may do, and nothing else', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq]);
    await handOverOrganiser(t.db, aina, eventId, pid(fariq), now);
    expect((await refusal(updateEvent(t.db, aina, eventId, edit, now))).kind).toBe('forbidden');
    expect((await refusal(deleteEvent(t.db, aina, eventId))).kind).toBe('forbidden');
    await updateEvent(t.db, fariq, eventId, edit, now);
    expect((await row(eventId)).location).toBe('Elsewhere');
    // Handing it back is the new organiser's to do.
    expect((await refusal(handOverOrganiser(t.db, aina, eventId, pid(fariq), now))).kind).toBe('forbidden');
    await handOverOrganiser(t.db, fariq, eventId, pid(aina), now);
    expect((await row(eventId)).hostId).toBe(aina.id);
  });

  it('lets the new organiser run the old one\'s bills, and leaves the old one their own', async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const paidByMei = await billFor(t.db, mei, eventId);
    const paidByAina = await billFor(t.db, aina, eventId);
    await handOverOrganiser(t.db, aina, eventId, pid(fariq), now);
    // The organiser may manage any bill, so Fariq now may; Aina is still the payer of her own bill, and no one else's.
    await deleteBill(t.db, fariq, paidByMei);
    expect((await refusal(deleteBill(t.db, aina, paidByMei))).kind).toBe('not_found');
    await deleteBill(t.db, aina, paidByAina);
  });

  it('lets the old organiser leave once nothing ties them to money', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq]);
    expect((await refusal(leaveEvent(t.db, aina, eventId, now))).message).toContain('Hand it over to someone else');
    await handOverOrganiser(t.db, aina, eventId, pid(fariq), now);
    await leaveEvent(t.db, aina, eventId, now);
    expect(await participantOf(t.db, eventId, aina)).toMatchObject({ leftReason: 'left' });
  });
});

describe('who it is told to', () => {
  it('writes a line for everyone in the event, worded from each side, and asks for an email to the new organiser only', async () => {
    const [aina, fariq, mei, sam] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei'), await addUser(t.db, 'Sam')];
    const { eventId, pid } = await eventWithMembers(t.db, aina, [fariq, mei]);
    // Someone invited, with an account, who hasn't answered: they see the event's title, so they hear too.
    await t.db.insert(participants).values({ id: newId(), eventId, email: sam.email, userId: sam.id, role: 'guest', answer: 'invited', sendStatus: 'sent' });

    const outbox: Notice[] = [];
    await handOverOrganiser(t.db, aina, eventId, pid(fariq), now, outbox);

    const lineFor = async (who: SessionUser) => (await listActivity(t.db, who)).rows.filter(line => line.kind === 'organiser_changed');
    for (const who of [aina, fariq, mei, sam]) expect(await lineFor(who), who.name).toHaveLength(1);
    const text = async (who: SessionUser) => activityText((await lineFor(who))[0], who.id);
    expect(await text(aina)).toBe('You made Fariq the organiser of Steamboat Night.');
    expect(await text(fariq)).toBe('Aina made you the organiser of Steamboat Night.');
    expect(await text(mei)).toBe('Aina made Fariq the organiser of Steamboat Night.');

    expect(outbox).toEqual([{ kind: 'organiser_changed', eventId, actorUserId: aina.id, actorName: 'Aina', eventTitle: 'Steamboat Night', to: [fariq.id] }]);
  });
});

describe('who it may be handed to', () => {
  async function scene() {
    const [aina, fariq, mei, sam] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei'), await addUser(t.db, 'Sam')];
    const made = await eventWithMembers(t.db, aina, [fariq, mei]);
    return { aina, fariq, mei, sam, ...made };
  }
  const unchanged = async (eventId: string, aina: SessionUser) => expect((await row(eventId)).hostId).toBe(aina.id);

  it('is for the organiser alone: a member is forbidden, and an outsider is told nothing exists', async () => {
    const { aina, fariq, mei, sam, eventId, pid } = await scene();
    expect((await refusal(handOverOrganiser(t.db, fariq, eventId, pid(mei), now))).kind).toBe('forbidden');
    expect((await refusal(handOverOrganiser(t.db, sam, eventId, pid(mei), now))).kind).toBe('not_found');
    await unchanged(eventId, aina);
  });

  it('is refused to someone who is only Maybe or Can\'t go, who hasn\'t answered, who left, or who is not in this event', async () => {
    const { aina, fariq, mei, sam, eventId, pid } = await scene();
    await setAnswer(t.db, fariq, eventId, 'maybe', now);
    expect(await refusal(handOverOrganiser(t.db, aina, eventId, pid(fariq), now))).toMatchObject({ kind: 'conflict', message: "Fariq hasn't said they're going. Hand it to someone who is." });
    await setAnswer(t.db, fariq, eventId, 'declined', now);
    expect((await refusal(handOverOrganiser(t.db, aina, eventId, pid(fariq), now))).kind).toBe('conflict');

    await t.db.insert(participants).values({ id: newId(), eventId, email: sam.email, userId: sam.id, role: 'guest', answer: 'invited', sendStatus: 'sent' });
    const invited = (await participantOf(t.db, eventId, sam)).id;
    expect((await refusal(handOverOrganiser(t.db, aina, eventId, invited, now))).kind).toBe('not_found');

    await leaveEvent(t.db, mei, eventId, now);
    expect((await refusal(handOverOrganiser(t.db, aina, eventId, pid(mei), now))).kind).toBe('not_found');

    // Someone who is in another event of Aina's, but not in this one.
    const zed = await addUser(t.db, 'Zed');
    const elsewhere = await eventWithMembers(t.db, aina, [zed]);
    const zedThere = (await participantOf(t.db, elsewhere.eventId, zed)).id;
    expect((await refusal(handOverOrganiser(t.db, aina, eventId, zedThere, now))).kind).toBe('not_found');
    await unchanged(eventId, aina);
  });

  it('is refused to oneself, and for an event that was cancelled', async () => {
    const { aina, fariq, eventId, pid } = await scene();
    expect(await refusal(handOverOrganiser(t.db, aina, eventId, pid(aina), now))).toMatchObject({ kind: 'conflict', message: "You're already organising this event." });
    await cancelEvent(t.db, aina, eventId, now);
    expect(await refusal(handOverOrganiser(t.db, aina, eventId, pid(fariq), now))).toMatchObject({ kind: 'conflict', message: 'This event was cancelled.' });
    await unchanged(eventId, aina);
  });
});
