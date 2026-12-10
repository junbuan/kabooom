import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser } from './helpers/people';
import { refusal } from './helpers/rules';
import { getPayQr, getProfile, saveProfile } from '../../src/lib/profiles';

/** Everything on Edit profile is saved in one go (spec §6.3). */

let t: TestDb;
beforeAll(async () => { t = await createTestDb(); });
afterAll(async () => { await t.drop(); });

const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array<number>(64).fill(1)]);

describe('a profile saved in one go', () => {
  it('saves the note, the QR code and the reminder choice together', async () => {
    const mei = await addUser(t.db, 'Mei');
    expect(await getProfile(t.db, mei.id)).toEqual({ payDetails: '', qrVersion: null, autoReminders: true, notices: true, eventReminders: true });
    const first = new Date('2026-11-15T01:00:00Z');
    await saveProfile(t.db, mei, { payDetails: '  DuitNow 012  ', qr: jpeg, autoReminders: false }, first);
    expect(await getProfile(t.db, mei.id)).toEqual({ payDetails: 'DuitNow 012', qrVersion: first.getTime(), autoReminders: false, notices: true, eventReminders: true });
    expect((await getPayQr(t.db, mei.id))?.contentType).toBe('image/jpeg');
    // Keeping the picture keeps it; every save moves the version, so pages fetch the picture afresh.
    const second = new Date('2026-11-15T02:00:00Z');
    await saveProfile(t.db, mei, { payDetails: 'DuitNow 012', qr: 'keep', autoReminders: true }, second);
    expect(await getProfile(t.db, mei.id)).toEqual({ payDetails: 'DuitNow 012', qrVersion: second.getTime(), autoReminders: true, notices: true, eventReminders: true });
    await saveProfile(t.db, mei, { payDetails: '', qr: 'remove', autoReminders: true, notices: true });
    expect(await getProfile(t.db, mei.id)).toEqual({ payDetails: '', qrVersion: null, autoReminders: true, notices: true, eventReminders: true });
    expect(await getPayQr(t.db, mei.id)).toBeNull();
  });

  // Review #1: emails about changes can be turned off, and a save that doesn't say leaves the choice alone.
  it('saves the emails-about-changes choice, and leaves it as it was when a save does not mention it', async () => {
    const mei = await addUser(t.db, 'Mei');
    expect((await getProfile(t.db, mei.id)).notices).toBe(true);
    await saveProfile(t.db, mei, { payDetails: '', qr: 'keep', autoReminders: true, notices: false });
    expect((await getProfile(t.db, mei.id)).notices).toBe(false);
    await saveProfile(t.db, mei, { payDetails: 'DuitNow 012', qr: 'keep', autoReminders: true });
    expect(await getProfile(t.db, mei.id)).toMatchObject({ payDetails: 'DuitNow 012', notices: false });
    await saveProfile(t.db, mei, { payDetails: 'DuitNow 012', qr: 'keep', autoReminders: true, notices: true });
    expect((await getProfile(t.db, mei.id)).notices).toBe(true);
  });

  it('refuses a note that is too long or a file that is not a picture, and changes nothing', async () => {
    const sam = await addUser(t.db, 'Sam');
    await saveProfile(t.db, sam, { payDetails: 'Maybank 1234', qr: 'keep', autoReminders: true, notices: true });
    expect(await refusal(saveProfile(t.db, sam, { payDetails: 'x'.repeat(601), qr: 'keep', autoReminders: false })))
      .toMatchObject({ kind: 'validation', fields: { payDetails: 'Keep it to 600 characters or fewer.' } });
    expect(await refusal(saveProfile(t.db, sam, { payDetails: 'New', qr: new TextEncoder().encode('<html>'), autoReminders: false })))
      .toMatchObject({ kind: 'validation', fields: { payQr: "That photo can't be used. Try another." } });
    expect(await getProfile(t.db, sam.id)).toMatchObject({ payDetails: 'Maybank 1234', autoReminders: true, notices: true });
  });
});
