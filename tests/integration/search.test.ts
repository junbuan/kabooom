import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { events, participants } from '../../src/lib/db/schema';
import { addDateOption } from '../../src/lib/date-vote';
import { createEvent } from '../../src/lib/events';
import { leaveEvent } from '../../src/lib/membership';
import { cleanQuery, likePattern, MAX_QUERY, MIN_QUERY, RESULTS_EACH, search } from '../../src/lib/search';
import { newId } from '../../src/lib/ids';

/** Search: events and bills whose words match, among those the person can open. */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const now = new Date('2027-01-20T04:00:00Z');

describe('cleanQuery and likePattern', () => {
  it('tidies what was typed, and reads no more than the limit', () => {
    expect(cleanQuery('  steam   boat\n')).toBe('steam boat');
    expect(cleanQuery('x'.repeat(MAX_QUERY + 20))).toHaveLength(MAX_QUERY);
    expect(cleanQuery('   ')).toBe('');
  });

  it('makes what was typed mean itself: % and _ and \\ are not wildcards', () => {
    expect(likePattern('50%_off\\')).toBe('%50\\%\\_off\\\\%');
    expect(likePattern('steam')).toBe('%steam%');
  });
});

describe('search', () => {
  it('finds events by name, place and plan, ignoring case, and bills by what they were for', async () => {
    const aina = await addUser(t.db, 'Aina');
    const fariq = await addUser(t.db, 'Fariq');
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    await t.db.update(events).set({ description: 'Bring a jacket: it is cold inside.' }).where(eq(events.id, eventId));
    await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '90.00', description: 'Haidilao hot pot' });
    for (const [query, kind] of [['steamboat', 'events'], ['HAIDILAO ss15', null], ['jacket', 'events'], ['pot', 'bills']] as const) {
      const found = await search(t.db, fariq, query, now);
      if (kind === 'events') expect(found.events.map(e => e.id), query).toEqual([eventId]);
      if (kind === 'bills') expect(found.bills.map(b => b.line), query).toEqual(['Haidilao hot pot · RM 90.00 · paid by Aina']);
    }
    const byPlace = await search(t.db, fariq, 'haidilao ss15', now);
    expect(byPlace.events).toEqual([{ id: eventId, title: 'Steamboat Night', place: 'Haidilao SS15', when: 'Sat, 30 Jan · 7:00 PM', answer: 'going', cancelled: false }]);
    // A word on the bill is not a word of the event.
    expect((await search(t.db, fariq, 'hot pot', now)).events).toEqual([]);
  });

  // While the date is voted on the event has no date yet: what it holds is only where the vote started (spec §6.3).
  it('says the date is still to be decided while it is being voted on', async () => {
    const aina = await addUser(t.db, 'Aina');
    const { eventId } = await eventWithMembers(t.db, aina, []);
    await addDateOption(t.db, aina, eventId, { startDate: '2027-02-06', startTime: '19:00', endDate: '', endTime: '' }, now);
    expect((await search(t.db, aina, 'steamboat', now)).events.map(event => event.when)).toEqual(['Date to be decided']);
  });

  it('does not search the plan of an event someone has only been invited to, nor the bills of one', async () => {
    const aina = await addUser(t.db, 'Aina');
    const wei = await addUser(t.db, 'Wei');
    const { eventId } = await eventWithMembers(t.db, aina, []);
    await t.db.update(events).set({ description: 'Secret itinerary' }).where(eq(events.id, eventId));
    await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '10.00', description: 'Secret bill' });
    await t.db.insert(participants).values({ id: newId(), eventId, email: wei.email, userId: wei.id, role: 'guest', answer: 'invited', sendStatus: 'sent' });
    const found = await search(t.db, wei, 'secret', now);
    expect(found.events).toEqual([]);
    expect(found.bills).toEqual([]);
    // The name is shown to an invitation, as the invitation page does.
    expect((await search(t.db, wei, 'steamboat', now)).events.map(e => e.id)).toEqual([eventId]);
  });

  it('finds nothing of an event someone is not in, has left, or never heard of', async () => {
    const aina = await addUser(t.db, 'Aina');
    const fariq = await addUser(t.db, 'Fariq');
    const stranger = await addUser(t.db, 'Sam');
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '10.00', description: 'Zebra dinner' });
    expect((await search(t.db, stranger, 'zebra', now)).bills).toEqual([]);
    expect((await search(t.db, stranger, 'steamboat', now)).events).toEqual([]);
    expect((await search(t.db, fariq, 'zebra', now)).bills).toHaveLength(1);
    await leaveEvent(t.db, fariq, eventId, now);
    expect((await search(t.db, fariq, 'zebra', now)).bills).toEqual([]);
    expect((await search(t.db, fariq, 'steamboat', now)).events).toEqual([]);
  });

  it('is not tricked by wildcards: 50% finds a bill called that, and a lone % or _ finds nothing', async () => {
    const aina = await addUser(t.db, 'Aina');
    const { eventId } = await eventWithMembers(t.db, aina, []);
    await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '10.00', description: '50% off lunch' });
    await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '10.00', description: 'Ordinary lunch' });
    expect((await search(t.db, aina, '50%', now)).bills.map(b => b.line)).toEqual(['50% off lunch · RM 10.00 · paid by Aina']);
    expect((await search(t.db, aina, '%%', now)).bills).toEqual([]);
    expect((await search(t.db, aina, '__', now)).bills).toEqual([]);
  });

  it('does not search for less than two letters, and says so', async () => {
    const aina = await addUser(t.db, 'Aina');
    await eventWithMembers(t.db, aina, []);
    expect(await search(t.db, aina, 'a', now)).toEqual({ query: 'a', tooShort: true, events: [], bills: [] });
    expect(await search(t.db, aina, '  ', now)).toEqual({ query: '', tooShort: false, events: [], bills: [] });
    expect(MIN_QUERY).toBe(2);
  });

  it('lists the newest first, and no more than a screenful of each', async () => {
    const aina = await addUser(t.db, 'Aina');
    for (let i = 0; i < RESULTS_EACH + 5; i++) {
      await createEvent(t.db, aina, { title: `Mala night ${String(i).padStart(2, '0')}`, startDate: `2027-03-${String((i % 28) + 1).padStart(2, '0')}`, place: 'SS15' }, now);
    }
    const found = await search(t.db, aina, 'mala night', now);
    expect(found.events).toHaveLength(RESULTS_EACH);
    // The 25 are on 1 to 25 March: the latest first, and the five earliest left off.
    expect(found.events[0].title).toBe('Mala night 24');
    expect(found.events.at(-1)!.title).toBe('Mala night 05');
  });
});
