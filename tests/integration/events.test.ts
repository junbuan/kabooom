import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { createTestDb } from './helpers/db';
import { addUser, eventWithMembers } from './helpers/people';
import { events, participants } from '../../src/lib/db/schema';
import { createEvent, getEventForUser, listEventsForUser, joinEvent, requireMember, type EventInput } from '../../src/lib/events';
import { newId } from '../../src/lib/ids';
import type { SessionUser } from '../../src/lib/session';

let t: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

// Noon in Malaysia on Friday 13 November 2026.
const now = new Date('2026-11-13T04:00:00Z');
const details: EventInput = { title: 'Steamboat Night', date: '2026-12-05', time: '19:00', place: 'Haidilao SS15' };

async function invite(eventId: string, person: SessionUser) {
  await t.db.insert(participants).values({ id: newId(), eventId, email: person.email, userId: person.id, role: 'guest' });
}
const rowOf = async (eventId: string, person: SessionUser) =>
  (await t.db.select().from(participants).where(and(eq(participants.eventId, eventId), eq(participants.userId, person.id))))[0];

describe('creating an event', () => {
  it('makes its organiser a joined member', async () => {
    const aina = await addUser(t.db, 'Aina');
    const { id } = await createEvent(t.db, aina, details, now);
    const [event] = await t.db.select().from(events).where(eq(events.id, id));
    expect(event.startsAt.toISOString()).toBe('2026-12-05T11:00:00.000Z');
    expect(event).toMatchObject({ title: 'Steamboat Night', location: 'Haidilao SS15', hostId: aina.id });
    expect(await rowOf(id, aina)).toMatchObject({ role: 'host', answer: 'going', email: aina.email });
  });

  it.each([
    [{ title: '   ' }, 'Give the event a name.'],
    [{ title: 'x'.repeat(81) }, 'Keep it to 80 characters or fewer.'],
    [{ place: '' }, 'Say where it is.'],
    [{ place: 'x'.repeat(121) }, 'Keep it to 120 characters or fewer.'],
    [{ date: '2026-02-30' }, 'Pick a date and time.'],
    [{ date: '2032-01-01' }, "That's more than five years away."],
  ])('refuses %j with the spec message', async (change, message) => {
    const aina = await addUser(t.db, 'Aina');
    await expect(createEvent(t.db, aina, { ...details, ...change }, now)).rejects.toMatchObject({ kind: 'validation', message });
  });

  it('allows a date in the past', async () => {
    const aina = await addUser(t.db, 'Aina');
    await expect(createEvent(t.db, aina, { ...details, date: '2026-01-10' }, now)).resolves.toHaveProperty('id');
  });
});

describe('seeing an event', () => {
  it('gives an outsider not_found, and an invited person only the basics', async () => {
    const aina = await addUser(t.db, 'Aina');
    const [mei, sam] = [await addUser(t.db, 'Mei'), await addUser(t.db, 'Sam')];
    const { id } = await createEvent(t.db, aina, details, now);
    await invite(id, mei);
    await expect(getEventForUser(t.db, sam, id, now)).rejects.toMatchObject({ kind: 'not_found' });
    const view = await getEventForUser(t.db, mei, id, now);
    expect(view).toMatchObject({ title: 'Steamboat Night', organiserName: 'Aina', members: [], invites: [], waitingCount: 0 });
    expect(view.you.joined).toBe(false);
  });

  it('lists members in bill order, and only the organiser sees invitations', async () => {
    const aina = await addUser(t.db, 'Aina');
    const [fariq, junhao] = [await addUser(t.db, 'Fariq'), await addUser(t.db, 'Jun Hao')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, junhao]);
    await t.db.insert(participants).values([
      { id: newId(), eventId, email: 'sent@example.com', role: 'guest', sendStatus: 'sent', lastSentAt: now },
      { id: newId(), eventId, email: 'failed@example.com', role: 'guest', sendStatus: 'failed', lastSentAt: now },
      { id: newId(), eventId, email: 'stuck@example.com', role: 'guest', sendStatus: 'pending', invitedAt: new Date(now.getTime() - 3 * 60_000) },
    ]);
    const asFariq = await getEventForUser(t.db, fariq, eventId, now);
    expect(asFariq.members.map(m => m.name)).toEqual(['Aina', 'Fariq', 'Jun Hao']);
    expect(asFariq.members[0].isOrganiser).toBe(true);
    expect(asFariq.invites).toEqual([]);
    expect(asFariq.waitingCount).toBe(3);
    const asAina = await getEventForUser(t.db, aina, eventId, now);
    expect(asAina.invites).toHaveLength(3);
    expect(asAina.invites.map(i => [i.email, i.sendStatus, i.canRetry])).toEqual(expect.arrayContaining([
      ['sent@example.com', 'sent', false], ['failed@example.com', 'failed', true], ['stuck@example.com', 'pending', true],
    ]));
  });
});

describe('Your events', () => {
  it('sorts invitations, upcoming and past events around midnight in Malaysia', async () => {
    const aina = await addUser(t.db, 'Aina');
    const mei = await addUser(t.db, 'Mei');
    const later = await createEvent(t.db, aina, { ...details, title: 'Later today', date: '2026-11-13', time: '20:00' }, now);
    const earlier = await createEvent(t.db, aina, { ...details, title: 'Earlier today', date: '2026-11-13', time: '09:00' }, now);
    const yesterday = await createEvent(t.db, aina, { ...details, title: 'Last night', date: '2026-11-12', time: '23:30' }, now);
    const lastWeek = await createEvent(t.db, aina, { ...details, title: 'Last week', date: '2026-11-06', time: '19:00' }, now);
    await invite(later.id, mei);
    for (const { id } of [earlier, yesterday, lastWeek]) { await invite(id, mei); await joinEvent(t.db, mei, id); }
    const lists = await listEventsForUser(t.db, mei, now);
    expect(lists.invitations.map(e => e.title)).toEqual(['Later today']);
    expect(lists.upcoming.map(e => e.title)).toEqual(['Earlier today']);
    expect(lists.past.map(e => e.title)).toEqual(['Last night', 'Last week']);
    expect(lists.upcoming[0]).toMatchObject({ memberCount: 2, isOrganiser: false, place: 'Haidilao SS15' });
    expect(lists.olderPastHidden).toBe(false);
  });

  it('keeps an invitation under Invitations until it is joined, even once the event has happened', async () => {
    const aina = await addUser(t.db, 'Aina');
    const mei = await addUser(t.db, 'Mei');
    // Last night's dinner, added afterwards so its bill can be split; Mei hasn't joined yet.
    const dinner = await createEvent(t.db, aina, { ...details, title: 'Last night', date: '2026-11-12', time: '19:00' }, now);
    const nextWeek = await createEvent(t.db, aina, { ...details, title: 'Next week', date: '2026-11-20', time: '19:00' }, now);
    for (const { id } of [dinner, nextWeek]) await invite(id, mei);
    const lists = await listEventsForUser(t.db, mei, now);
    expect(lists.invitations.map(e => e.title)).toEqual(['Last night', 'Next week']);
    expect([lists.upcoming, lists.past]).toEqual([[], []]);
  });

  it('shows the 30 most recent past events and says when older ones are hidden', async () => {
    const aina = await addUser(t.db, 'Aina');
    for (let day = 1; day <= 31; day++) await createEvent(t.db, aina, { ...details, date: `2026-10-${String(day).padStart(2, '0')}` }, now);
    const lists = await listEventsForUser(t.db, aina, now);
    expect(lists.past).toHaveLength(30);
    expect(lists.past[0].startsAt.toISOString()).toBe('2026-10-31T11:00:00.000Z');
    expect(lists.olderPastHidden).toBe(true);
  });
});

describe('joining', () => {
  it('marks an invited person as going, once, and refuses outsiders', async () => {
    const aina = await addUser(t.db, 'Aina');
    const [mei, sam] = [await addUser(t.db, 'Mei'), await addUser(t.db, 'Sam')];
    const { id } = await createEvent(t.db, aina, details, now);
    await invite(id, mei);
    await joinEvent(t.db, mei, id);
    const joined = await rowOf(id, mei);
    expect(joined.answer).toBe('going');
    expect(joined.answeredAt).toBeInstanceOf(Date);
    await joinEvent(t.db, mei, id);
    expect((await rowOf(id, mei)).answeredAt).toEqual(joined.answeredAt);
    await expect(joinEvent(t.db, sam, id)).rejects.toMatchObject({ kind: 'not_found' });
  });

  it('requireMember lets in only people who have joined', async () => {
    const aina = await addUser(t.db, 'Aina');
    const mei = await addUser(t.db, 'Mei');
    const { id } = await createEvent(t.db, aina, details, now);
    await invite(id, mei);
    await expect(requireMember(t.db, mei, id)).rejects.toMatchObject({ kind: 'not_found' });
    await joinEvent(t.db, mei, id);
    expect(await requireMember(t.db, mei, id)).toEqual({ eventId: id, participantId: (await rowOf(id, mei)).id, isOrganiser: false });
    expect((await requireMember(t.db, aina, id)).isOrganiser).toBe(true);
  });
});
