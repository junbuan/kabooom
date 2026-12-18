import { eq } from 'drizzle-orm';
import { recordActivity } from './activity';
import type { Db } from './db/client';
import { events } from './db/schema';
import { conflict, notFound, validation } from './errors';
import { CANCELLED, eventAudience, requireOrganiser } from './events';
import type { SessionUser } from './session';

/**
 * The photos of an event: the organiser adds a link to wherever they are (a Google Photos or iCloud album, say), usually once it
 * is over, and every member sees a button to open it. Kabooom keeps no photos itself, only the address.
 */

/** The longest a link may be; the database holds the same limit. */
export const ALBUM_MAX = 500;
const NOT_A_LINK = "That doesn't look like a web address. Paste the link to the photos.";

/**
 * What was typed for the link: nothing removes it; a web address is kept as a web address, with `https://` put in front when the
 * person left it off. Only `http` and `https` are links: anything else (a script, a file, an app's own address) is refused, so a
 * button on the page never does more than open a web page.
 */
export function normaliseAlbumUrl(text: string): { ok: true; url: string | null } | { ok: false; message: string } {
  const typed = text.trim();
  if (typed === '') return { ok: true, url: null };
  if ([...typed].length > ALBUM_MAX) return { ok: false, message: `Keep the link to ${ALBUM_MAX} characters or fewer.` };
  // "photos.app.goo.gl/abc" has no scheme: add one. "javascript:alert(1)" has one that is not a web address: refuse it, don't dress it up.
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(typed) || /^(javascript|data|file|vbscript|blob|mailto|tel):/i.test(typed);
  let url: URL;
  try {
    url = new URL(hasScheme ? typed : `https://${typed}`);
  } catch {
    return { ok: false, message: NOT_A_LINK };
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !url.hostname.includes('.') || url.username !== '' || url.password !== '') {
    return { ok: false, message: NOT_A_LINK };
  }
  const link = url.toString();
  return [...link].length > ALBUM_MAX ? { ok: false, message: `Keep the link to ${ALBUM_MAX} characters or fewer.` } : { ok: true, url: link };
}

/**
 * Sets, changes or (with nothing) removes the link to an event's photos. Only the organiser may, and not once it is cancelled.
 * Adding or changing it tells everyone in the event in Notifications; removing it tells nobody.
 */
export async function setAlbumLink(db: Db, actor: SessionUser, eventId: string, text: string, now = new Date()): Promise<{ url: string | null }> {
  await requireOrganiser(db, actor, eventId);
  const read = normaliseAlbumUrl(text);
  if (!read.ok) throw validation({ albumUrl: read.message });
  await db.transaction(async tx => {
    const [event] = await tx.select({ title: events.title, cancelledAt: events.cancelledAt, albumUrl: events.albumUrl }).from(events).where(eq(events.id, eventId)).for('no key update');
    if (!event) throw notFound();
    if (event.cancelledAt) throw conflict(CANCELLED);
    if (event.albumUrl === read.url) return;
    await tx.update(events).set({ albumUrl: read.url, updatedAt: now }).where(eq(events.id, eventId));
    if (read.url !== null) {
      const audience = await eventAudience(tx, eventId);
      await recordActivity(tx, {
        kind: 'photos_linked', eventId, actorUserId: actor.id, details: { actorName: actor.name, eventTitle: event.title }, to: [actor.id, ...audience],
      }, now);
    }
  });
  return { url: read.url };
}

/** The address as a short name for the button's hint: "photos.app.goo.gl", without "www.". */
export function albumHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}
