import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { closeBill, markIPaid } from '../../src/lib/bills/settle';
import { EXPORT_ROWS, exportMyData } from '../../src/lib/my-data';
import { setMuted } from '../../src/lib/events';
import { recordEmail } from '../../src/lib/mail/log';
import { saveProfile } from '../../src/lib/profiles';
import { postUpdate } from '../../src/lib/updates';

/** "Download my data": what Kabooom keeps about one person, and nothing of anybody else's. */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const now = new Date('2027-01-20T04:00:00Z');

describe('exportMyData', () => {
  it('holds the account, the settings and the place in each event', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    await saveProfile(t.db, fariq, { payDetails: 'DuitNow 012-345 6789', qr: 'keep', autoReminders: false, notices: true });
    await setMuted(t.db, fariq, eventId, true, now);
    const data = await exportMyData(t.db, fariq, now);
    expect(data.exportedAt).toBe(now.toISOString());
    expect(data.account).toMatchObject({ name: 'Fariq', email: fariq.email, emailVerified: true });
    expect(data.settings).toEqual({
      howToPayMe: 'DuitNow 012-345 6789', hasPaymentQrCode: false, automaticPaymentReminders: false, emailsAboutChanges: true, emailTheDayBeforeAnEvent: true,
    });
    expect(data.events).toHaveLength(1);
    expect(data.events[0]).toMatchObject({ id: eventId, title: 'Steamboat Night', place: 'Haidilao SS15', role: 'guest', answer: 'going', muted: true, cancelled: false, left: null });
    // The organiser's own file says so.
    expect((await exportMyData(t.db, aina, now)).events[0]).toMatchObject({ role: 'organiser', muted: false });
  });

  it('lists the bills a person is on or paid, with their own share and how it stands', async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '90.00', description: 'Haidilao SS15' });
    await closeBill(t.db, aina, billId);
    await markIPaid(t.db, fariq, billId);
    const fariqs = await exportMyData(t.db, fariq, now);
    expect(fariqs.bills).toHaveLength(1);
    expect(fariqs.bills[0]).toMatchObject({
      description: 'Haidilao SS15', eventTitle: 'Steamboat Night', paidBy: 'Aina', status: 'closed', currency: 'MYR', totalRinggit: '90.00', totalInCurrency: '90.00',
      you: { mealStatus: 'not_entered', shareRinggit: '30.00', payment: 'says_paid' },
    });
    const ainas = await exportMyData(t.db, aina, now);
    expect(ainas.bills[0].you).toMatchObject({ shareRinggit: '30.00', payment: 'paid' });
  });

  it('says a bill in another currency in that currency, and the share in ringgit', async () => {
    const [aina, fariq] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '54.50', currency: 'CHF', ringgit: '267.30', description: 'Fondue' });
    await closeBill(t.db, aina, billId);
    const bill = (await exportMyData(t.db, fariq, now)).bills[0];
    expect(bill).toMatchObject({ currency: 'CHF', totalInCurrency: '54.50', totalRinggit: '267.30' });
    expect(bill.you!.shareRinggit).toBe('133.65');
  });

  it('holds only their own: no other address, no other pay details, no other notifications', async () => {
    const [aina, fariq, mei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Fariq'), await addUser(t.db, 'Mei')];
    const { eventId } = await eventWithMembers(t.db, aina, [fariq, mei]);
    await saveProfile(t.db, mei, { payDetails: 'Mei secret account 998877665544', qr: 'keep', autoReminders: true, notices: true });
    await recordEmail(t.db, { kind: 'notice', toEmail: mei.email, status: 'sent' });
    await recordEmail(t.db, { kind: 'notice', toEmail: fariq.email, status: 'sent' });
    await postUpdate(t.db, aina, eventId, 'We meet at 6:45.', now);
    const text = JSON.stringify(await exportMyData(t.db, fariq, now));
    expect(text).not.toContain(mei.email);
    expect(text).not.toContain(aina.email);
    expect(text).not.toContain('998877665544');
    const data = await exportMyData(t.db, fariq, now);
    expect(data.emailsSentToYou).toEqual([{ kind: 'notice', status: 'sent', when: expect.any(String) }]);
    // What was written to Fariq is there, with what the app shows him; Mei's own lines are hers.
    expect(data.notifications.some(line => line.kind === 'update_posted' && line.eventId === eventId)).toBe(true);
    expect(data.notifications.every(line => line.eventId === null || line.eventId === eventId)).toBe(true);
  });

  it('does not show the plan of an event someone has only been invited to', async () => {
    const [aina, wei] = [await addUser(t.db, 'Aina'), await addUser(t.db, 'Wei')];
    const { eventId } = await eventWithMembers(t.db, aina, []);
    const { participants } = await import('../../src/lib/db/schema');
    const { newId } = await import('../../src/lib/ids');
    const { events } = await import('../../src/lib/db/schema');
    const { eq } = await import('drizzle-orm');
    await t.db.update(events).set({ description: 'Secret itinerary' }).where(eq(events.id, eventId));
    await t.db.insert(participants).values({ id: newId(), eventId, email: wei.email, userId: wei.id, role: 'guest', answer: 'invited', sendStatus: 'sent' });
    const data = await exportMyData(t.db, wei, now);
    expect(data.events[0]).toMatchObject({ answer: 'invited', plan: null });
    expect(JSON.stringify(data)).not.toContain('Secret itinerary');
    expect((await exportMyData(t.db, aina, now)).events[0].plan).toBe('Secret itinerary');
  });

  it('is empty, not an error, for someone with nothing yet', async () => {
    const sam = await addUser(t.db, 'Sam');
    const data = await exportMyData(t.db, sam, now);
    expect(data).toMatchObject({ events: [], bills: [], notifications: [], emailsSentToYou: [] });
    expect(data.settings.howToPayMe).toBe('');
    expect(EXPORT_ROWS).toBeGreaterThan(0);
  });
});
