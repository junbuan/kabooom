import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, eventWithMembers } from './helpers/people';
import { countUnread, listActivity } from '../../src/lib/activity';
import { setAlbumLink } from '../../src/lib/album';
import { cancelEvent, getEventForUser, setMuted } from '../../src/lib/events';

/** The link to an event's photos: the organiser's to add, every member's to open. */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const now = new Date('2027-02-01T04:00:00Z');
async function trio() {
  const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
  const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
  return { aina, fariq, mei, eventId };
}

describe('setAlbumLink', () => {
  it('saves the link, which members see and an outsider does not', async () => {
    const { aina, fariq, eventId } = await trio();
    expect(await setAlbumLink(t.db, aina, eventId, 'photos.app.goo.gl/abc123', now)).toEqual({ url: 'https://photos.app.goo.gl/abc123' });
    expect((await getEventForUser(t.db, fariq, eventId, now)).albumUrl).toBe('https://photos.app.goo.gl/abc123');
    // Someone only invited does not see it: like the plan, it is for people in the event.
    const wei = await addUser(t.db, 'Wei');
    const { participants } = await import('../../src/lib/db/schema');
    const { newId } = await import('../../src/lib/ids');
    await t.db.insert(participants).values({ id: newId(), eventId, email: wei.email, userId: wei.id, role: 'guest', answer: 'invited', sendStatus: 'sent' });
    expect((await getEventForUser(t.db, wei, eventId, now)).albumUrl).toBeNull();
  });

  it('tells everyone in Notifications when it is added or changed, the organiser\'s own line already read, and not when it is removed', async () => {
    const { aina, fariq, mei, eventId } = await trio();
    await setAlbumLink(t.db, aina, eventId, 'https://example.com/a', now);
    for (const person of [fariq, mei]) {
      const lines = (await listActivity(t.db, person)).rows.filter(row => row.kind === 'photos_linked');
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({ eventId, actorUserId: aina.id, readAt: null });
    }
    expect((await listActivity(t.db, aina)).rows.find(row => row.kind === 'photos_linked')!.readAt).not.toBeNull();
    // The same link again changes nothing; another is news; removing it is not.
    await setAlbumLink(t.db, aina, eventId, 'https://example.com/a', now);
    expect((await listActivity(t.db, fariq)).rows.filter(row => row.kind === 'photos_linked')).toHaveLength(1);
    await setAlbumLink(t.db, aina, eventId, 'https://example.com/b', now);
    expect((await listActivity(t.db, fariq)).rows.filter(row => row.kind === 'photos_linked')).toHaveLength(2);
    expect(await setAlbumLink(t.db, aina, eventId, '', now)).toEqual({ url: null });
    expect((await listActivity(t.db, fariq)).rows.filter(row => row.kind === 'photos_linked')).toHaveLength(2);
    expect((await getEventForUser(t.db, fariq, eventId, now)).albumUrl).toBeNull();
  });

  it('is chatter for someone who muted the event: listed, but not counted as new', async () => {
    const { aina, fariq, eventId } = await trio();
    await setMuted(t.db, fariq, eventId, true, now);
    await setAlbumLink(t.db, aina, eventId, 'https://example.com/a', now);
    expect((await listActivity(t.db, fariq)).rows.some(row => row.kind === 'photos_linked')).toBe(true);
    expect(await countUnread(t.db, fariq.id)).toBe(0);
  });

  it('is for the organiser, and refuses what is not a web address, and a cancelled event', async () => {
    const { aina, fariq, eventId } = await trio();
    const stranger = await addUser(t.db, 'Sam');
    await expect(setAlbumLink(t.db, fariq, eventId, 'https://example.com/a', now)).rejects.toMatchObject({ kind: 'forbidden' });
    await expect(setAlbumLink(t.db, stranger, eventId, 'https://example.com/a', now)).rejects.toMatchObject({ kind: 'not_found' });
    await expect(setAlbumLink(t.db, aina, eventId, 'javascript:alert(1)', now)).rejects.toMatchObject({ kind: 'validation', fields: { albumUrl: expect.stringContaining('web address') } });
    expect((await getEventForUser(t.db, aina, eventId, now)).albumUrl).toBeNull();
    await cancelEvent(t.db, aina, eventId, now);
    await expect(setAlbumLink(t.db, aina, eventId, 'https://example.com/a', now)).rejects.toMatchObject({ kind: 'conflict', message: 'This event was cancelled.' });
  });
});
