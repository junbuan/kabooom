import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, eq, inArray } from 'drizzle-orm';
import { createTestDb } from './helpers/db';
import { addUser, eventWithMembers } from './helpers/people';
import { refusal } from './helpers/rules';
import { events, participants } from '../../src/lib/db/schema';
import { createEvent, getEventForUser, listEventsForUser, requireMember, requireOrganiser, setAnswer, type EventInput } from '../../src/lib/events';
import { newId } from '../../src/lib/ids';
import type { SessionUser } from '../../src/lib/session';

let t: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

// Noon in Malaysia on Friday 13 November 2026.
const now = new Date('2026-11-13T04:00:00Z');
const details: EventInput = { title: 'Steamboat Night', startDate: '2026-12-05', startTime: '19:00', place: 'Haidilao SS15' };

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
    [{ startDate: '2026-02-30' }, 'Pick a start date.'],
    [{ startDate: '2032-01-01' }, "That's more than five years away."],
    [{ endDate: '2026-12-04', endTime: '20:00' }, 'The end must be after the start.'],
  ])('refuses %j with the spec message', async (change, message) => {
    const aina = await addUser(t.db, 'Aina');
    await expect(createEvent(t.db, aina, { ...details, ...change }, now)).rejects.toMatchObject({ kind: 'validation', message });
  });

  it('stores an all-day range, and times without an end', async () => {
    const aina = await addUser(t.db, 'Aina');
    const trip = await createEvent(t.db, aina, { title: 'Penang trip', startDate: '2026-12-11', endDate: '2026-12-13', place: 'George Town' }, now);
    const dinner = await createEvent(t.db, aina, details, now);
    const rows = await t.db.select().from(events).where(inArray(events.id, [trip.id, dinner.id]));
    const byId = new Map(rows.map(r => [r.id, r]));
    expect(byId.get(trip.id)).toMatchObject({ startsAt: new Date('2026-12-10T16:00:00Z'), endsAt: new Date('2026-12-12T16:00:00Z'), allDay: true });
    expect(byId.get(dinner.id)).toMatchObject({ startsAt: new Date('2026-12-05T11:00:00Z'), endsAt: null, allDay: false });
  });

  it('allows a date in the past', async () => {
    const aina = await addUser(t.db, 'Aina');
    await expect(createEvent(t.db, aina, { ...details, startDate: '2026-01-10' }, now)).resolves.toHaveProperty('id');
  });

  // Review U1: a double tap on Create event sent the form twice, and made two events.
  it('makes one event when the same form is sent twice at once', async () => {
    const aina = await addUser(t.db, 'Aina');
    const form = { ...details, submitToken: 'form-0001' };
    const [first, second, third] = await Promise.all([createEvent(t.db, aina, form, now), createEvent(t.db, aina, form, now), createEvent(t.db, aina, form, now)]);
    expect(second.id).toBe(first.id);
    expect(third.id).toBe(first.id);
    expect(await t.db.select({ id: events.id }).from(events).where(eq(events.hostId, aina.id))).toHaveLength(1);
    expect(await t.db.select({ id: participants.id }).from(participants).where(eq(participants.eventId, first.id))).toHaveLength(1);
  });

  it('gives back the same event when the same form is sent again afterwards', async () => {
    const aina = await addUser(t.db, 'Aina');
    const first = await createEvent(t.db, aina, { ...details, submitToken: 'form-0002' }, now);
    expect((await createEvent(t.db, aina, { ...details, submitToken: 'form-0002' }, new Date(now.getTime() + 60_000))).id).toBe(first.id);
  });

  it('makes an event for each form, and for every send that has no token', async () => {
    const aina = await addUser(t.db, 'Aina');
    const ids = new Set([
      (await createEvent(t.db, aina, { ...details, submitToken: 'form-0003' }, now)).id,
      (await createEvent(t.db, aina, { ...details, submitToken: 'form-0004' }, now)).id,
      (await createEvent(t.db, aina, details, now)).id,
      (await createEvent(t.db, aina, details, now)).id,
    ]);
    expect(ids.size).toBe(4);
  });

  it("never mistakes someone else's form for the same send", async () => {
    const [aina, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Mei')];
    const first = await createEvent(t.db, aina, { ...details, submitToken: 'form-0005' }, now);
    expect((await createEvent(t.db, mei, { ...details, submitToken: 'form-0005' }, now)).id).not.toBe(first.id);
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
    const later = await createEvent(t.db, aina, { ...details, title: 'Later today', startDate: '2026-11-13', startTime: '20:00' }, now);
    const earlier = await createEvent(t.db, aina, { ...details, title: 'Earlier today', startDate: '2026-11-13', startTime: '09:00' }, now);
    const yesterday = await createEvent(t.db, aina, { ...details, title: 'Last night', startDate: '2026-11-12', startTime: '23:30' }, now);
    const lastWeek = await createEvent(t.db, aina, { ...details, title: 'Last week', startDate: '2026-11-06', startTime: '19:00' }, now);
    await invite(later.id, mei);
    for (const { id } of [earlier, yesterday, lastWeek]) { await invite(id, mei); await setAnswer(t.db, mei, id, 'going'); }
    const lists = await listEventsForUser(t.db, mei, now);
    expect(lists.invitations.map(e => e.title)).toEqual(['Later today']);
    expect(lists.upcoming.map(e => e.title)).toEqual(['Earlier today']);
    expect(lists.past.map(e => e.title)).toEqual(['Last night', 'Last week']);
    expect(lists.upcoming[0]).toMatchObject({ memberCount: 2, isOrganiser: false, place: 'Haidilao SS15' });
    expect(lists.olderPastHidden).toBe(false);
    // Home, Events and Activity read only what isn't over; History only what is.
    const current = await listEventsForUser(t.db, mei, now, 'current');
    expect([current.invitations, current.upcoming, current.past].map(list => list.map(e => e.title))).toEqual([['Later today'], ['Earlier today'], []]);
    const past = await listEventsForUser(t.db, mei, now, 'past');
    expect([past.invitations, past.upcoming, past.past].map(list => list.map(e => e.title))).toEqual([[], [], ['Last night', 'Last week']]);
  });

  it('keeps an invitation under Invitations until it is joined, even once the event has happened', async () => {
    const aina = await addUser(t.db, 'Aina');
    const mei = await addUser(t.db, 'Mei');
    // Last night's dinner, added afterwards so its bill can be split; Mei hasn't joined yet.
    const dinner = await createEvent(t.db, aina, { ...details, title: 'Last night', startDate: '2026-11-12', startTime: '19:00' }, now);
    const nextWeek = await createEvent(t.db, aina, { ...details, title: 'Next week', startDate: '2026-11-20', startTime: '19:00' }, now);
    for (const { id } of [dinner, nextWeek]) await invite(id, mei);
    const lists = await listEventsForUser(t.db, mei, now);
    expect(lists.invitations.map(e => e.title)).toEqual(['Last night', 'Next week']);
    expect([lists.upcoming, lists.past]).toEqual([[], []]);
    expect((await listEventsForUser(t.db, mei, now, 'current')).invitations.map(e => e.title)).toEqual(['Last night', 'Next week']);
    expect((await listEventsForUser(t.db, mei, now, 'past')).past).toEqual([]);
  });

  it('keeps a trip in progress under Upcoming and orders History by when events ended', async () => {
    const aina = await addUser(t.db, 'Aina');
    const make = (title: string, fields: Partial<EventInput>) => createEvent(t.db, aina, { title, place: 'Somewhere', ...fields }, now);
    await make('Penang trip', { startDate: '2026-11-12', endDate: '2026-11-14' });
    await make('Camping', { startDate: '2026-11-01', endDate: '2026-11-08' });
    await make('Karaoke', { startDate: '2026-11-10', startTime: '19:00' });
    await make('Long weekend', { startDate: '2026-11-05', endDate: '2026-11-11' });
    const lists = await listEventsForUser(t.db, aina, now);
    expect(lists.upcoming.map(e => e.title)).toEqual(['Penang trip']);
    expect(lists.upcoming[0]).toMatchObject({ allDay: true, endsAt: new Date('2026-11-13T16:00:00Z') });
    expect(lists.past.map(e => e.title)).toEqual(['Long weekend', 'Karaoke', 'Camping']);
    expect((await listEventsForUser(t.db, aina, now, 'current')).upcoming.map(e => e.title)).toEqual(['Penang trip']);
    expect((await listEventsForUser(t.db, aina, now, 'past')).past.map(e => e.title)).toEqual(['Long weekend', 'Karaoke', 'Camping']);
  });

  it('shows the 30 most recent past events and says when older ones are hidden', async () => {
    const aina = await addUser(t.db, 'Aina');
    for (let day = 1; day <= 31; day++) await createEvent(t.db, aina, { ...details, startDate: `2026-10-${String(day).padStart(2, '0')}` }, now);
    const lists = await listEventsForUser(t.db, aina, now);
    expect(lists.past).toHaveLength(30);
    expect(lists.past[0].startsAt.toISOString()).toBe('2026-10-31T11:00:00.000Z');
    expect(lists.olderPastHidden).toBe(true);
    const history = await listEventsForUser(t.db, aina, now, 'past');
    expect(history.past.map(e => e.startsAt.toISOString())).toEqual(lists.past.map(e => e.startsAt.toISOString()));
    expect(history.olderPastHidden).toBe(true);
  });

  // Review F11: History stopped at 30 with no way to see the rest.
  it('shows as many more past events as it is asked for, newest first, and stops saying older ones are hidden once all show', async () => {
    const aina = await addUser(t.db, 'Aina');
    // 35 days in a row, 1 August to 4 September: all before `now`.
    for (let i = 0; i < 35; i++) {
      await createEvent(t.db, aina, { ...details, startDate: new Date(Date.UTC(2026, 7, 1 + i)).toISOString().slice(0, 10) }, now);
    }
    const first = await listEventsForUser(t.db, aina, now, 'past');
    expect(first.past).toHaveLength(30);
    expect(first.olderPastHidden).toBe(true);
    const more = await listEventsForUser(t.db, aina, now, 'past', 60);
    expect(more.past).toHaveLength(35);
    expect(more.olderPastHidden).toBe(false);
    // The first 30 are the same 30, in the same order, and the five older ones follow them.
    expect(more.past.slice(0, 30).map(e => e.id)).toEqual(first.past.map(e => e.id));
    expect(more.past.at(-1)!.startsAt.toISOString()).toBe('2026-08-01T11:00:00.000Z');
    // Asking for exactly as many as there are is not "more hidden".
    expect((await listEventsForUser(t.db, aina, now, 'past', 35)).olderPastHidden).toBe(false);
    expect((await listEventsForUser(t.db, aina, now, 'past', 34)).olderPastHidden).toBe(true);
  });

  it('keeps the number it is asked for between one and its largest', async () => {
    const aina = await addUser(t.db, 'Aina');
    for (let n = 0; n < 5; n++) await createEvent(t.db, aina, { ...details, startDate: `2026-09-${String(n + 1).padStart(2, '0')}` }, now);
    expect((await listEventsForUser(t.db, aina, now, 'past', 2)).past).toHaveLength(2);
    expect((await listEventsForUser(t.db, aina, now, 'past', 2)).olderPastHidden).toBe(true);
    expect((await listEventsForUser(t.db, aina, now, 'past', 0)).past).toHaveLength(5);
    expect((await listEventsForUser(t.db, aina, now, 'past', Number.NaN)).past).toHaveLength(5);
    expect((await listEventsForUser(t.db, aina, now, 'past', -4)).past).toHaveLength(1);
    expect((await listEventsForUser(t.db, aina, now, 'past', 1e9)).past).toHaveLength(5);
  });
});

describe("the organiser's own rules", () => {
  it('let in only the organiser: another member is forbidden, and anyone not in it yet is not found', async () => {
    const [aina, fariq, mei, sam] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei'), await addUser(t.db, 'Sam')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    // Mei is invited but hasn't answered: not a member yet.
    await invite(eventId, mei);
    expect(await requireOrganiser(t.db, aina, eventId)).toMatchObject({ eventId, isOrganiser: true });
    expect((await refusal(requireOrganiser(t.db, fariq, eventId))).kind).toBe('forbidden');
    expect((await refusal(requireOrganiser(t.db, mei, eventId))).kind).toBe('not_found');
    expect((await refusal(requireOrganiser(t.db, sam, eventId))).kind).toBe('not_found');
  });
});

describe('the plan', () => {
  it('is stored with plain line breaks counted once, and only members see it', async () => {
    const aina = await addUser(t.db, 'Aina');
    const mei = await addUser(t.db, 'Mei');
    const typed = `  ${'a'.repeat(1999)}\r\n${'b'.repeat(2000)}  `;
    const { id } = await createEvent(t.db, aina, { ...details, plan: typed }, now);
    const [row] = await t.db.select().from(events).where(eq(events.id, id));
    expect(row.description).toBe(`${'a'.repeat(1999)}\n${'b'.repeat(2000)}`);
    expect((await getEventForUser(t.db, aina, id, now)).plan).toBe(row.description);
    await invite(id, mei);
    expect((await getEventForUser(t.db, mei, id, now)).plan).toBe('');
  });
  it('refuses a plan over 4,000 characters', async () => {
    const aina = await addUser(t.db, 'Aina');
    await expect(createEvent(t.db, aina, { ...details, plan: `${'a'.repeat(2000)}\n${'b'.repeat(2000)}` }, now))
      .rejects.toMatchObject({ kind: 'validation', fields: { plan: 'Keep the plan to 4,000 characters or fewer.' } });
  });
});

describe('joining', () => {
  it('marks an invited person as going, once, and refuses outsiders', async () => {
    const aina = await addUser(t.db, 'Aina');
    const [mei, sam] = [await addUser(t.db, 'Mei'), await addUser(t.db, 'Sam')];
    const { id } = await createEvent(t.db, aina, details, now);
    await invite(id, mei);
    await setAnswer(t.db, mei, id, 'going');
    const joined = await rowOf(id, mei);
    expect(joined.answer).toBe('going');
    expect(joined.answeredAt).toBeInstanceOf(Date);
    await setAnswer(t.db, mei, id, 'going');
    expect((await rowOf(id, mei)).answeredAt).toEqual(joined.answeredAt);
    await expect(setAnswer(t.db, sam, id, 'going')).rejects.toMatchObject({ kind: 'not_found' });
  });

  it('requireMember lets in only people who have joined', async () => {
    const aina = await addUser(t.db, 'Aina');
    const mei = await addUser(t.db, 'Mei');
    const { id } = await createEvent(t.db, aina, details, now);
    await invite(id, mei);
    await expect(requireMember(t.db, mei, id)).rejects.toMatchObject({ kind: 'not_found' });
    await setAnswer(t.db, mei, id, 'going');
    expect(await requireMember(t.db, mei, id)).toEqual({ eventId: id, participantId: (await rowOf(id, mei)).id, isOrganiser: false });
    expect((await requireMember(t.db, aina, id)).isOrganiser).toBe(true);
  });
});
