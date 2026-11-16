import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestDb, type TestDb } from './helpers/db';
import { addUser, billFor, eventWithMembers } from './helpers/people';
import { refusal } from './helpers/rules';
import { getBillForUser, getBillPayerQr } from '../../src/lib/bills/read';
import { getPayQr, getProfile, saveProfile } from '../../src/lib/profiles';
import type { SessionUser } from '../../src/lib/session';

let t: TestDb;
let aina: SessionUser, fariq: SessionUser, sam: SessionUser;

beforeAll(async () => {
  t = await createTestDb();
  aina = await addUser(t.db, 'Aina');
  fariq = await addUser(t.db, 'Fariq');
  sam = await addUser(t.db, 'Sam');
});
afterAll(async () => { await t.drop(); });

/** Edit profile's Save with only the QR code changed, as these tests need. */
const setQr = (who: SessionUser, qr: Uint8Array | 'remove', payDetails = '') => saveProfile(t.db, who, { payDetails, qr, autoReminders: true });
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array<number>(64).fill(3)]);
const NOT_A_PHOTO = "That photo can't be used. Try another.";

describe('a payment QR code', () => {
  it('is kept as the image its bytes show, and can be removed', async () => {
    const mei = await addUser(t.db, 'Mei');
    expect(await getPayQr(t.db, mei.id)).toBeNull();
    await setQr(mei, png);
    const stored = await getPayQr(t.db, mei.id);
    expect(stored?.contentType).toBe('image/png');
    expect(Buffer.from(png).equals(stored!.data)).toBe(true);
    // Saving the note afterwards keeps the QR, and removing the QR keeps the note.
    await saveProfile(t.db, mei, { payDetails: 'DuitNow 012-345 6789', qr: 'keep', autoReminders: true });
    expect((await getPayQr(t.db, mei.id))?.contentType).toBe('image/png');
    await setQr(mei, 'remove', 'DuitNow 012-345 6789');
    expect(await getPayQr(t.db, mei.id)).toBeNull();
    await setQr(mei, 'remove', 'DuitNow 012-345 6789');
  });

  it('refuses a file that only pretends to be a picture, or is too big', async () => {
    const html = new TextEncoder().encode('<!doctype html><script>alert(1)</script>');
    const huge = new Uint8Array(1_572_865);
    huge.set([0xff, 0xd8, 0xff]);
    for (const fake of [html, huge, new Uint8Array()]) {
      expect(await refusal(setQr(aina, fake))).toMatchObject({ kind: 'validation', message: NOT_A_PHOTO, fields: { payQr: NOT_A_PHOTO } });
    }
    expect(await getPayQr(t.db, aina.id)).toBeNull();
  });

  it('is shown on the payer\'s bills to people in the event, and to nobody else', async () => {
    const { eventId } = await eventWithMembers(t.db, aina, [fariq]);
    const billId = await billFor(t.db, aina, eventId, { splitMode: 'equal', total: '30' });
    expect((await getBillForUser(t.db, fariq, billId)).payer.qrVersion).toBeNull();
    expect(await getBillPayerQr(t.db, fariq, billId)).toBeNull();

    await setQr(aina, png);
    const first = (await getBillForUser(t.db, fariq, billId)).payer.qrVersion;
    expect(first).toEqual(expect.any(Number));
    // A replaced picture gets a new version, so pages ask for it afresh (spec §6.2).
    await new Promise(resolve => setTimeout(resolve, 5));
    await setQr(aina, png);
    expect((await getBillForUser(t.db, fariq, billId)).payer.qrVersion).toBeGreaterThan(first!);
    const version = (await getBillForUser(t.db, fariq, billId)).payer.qrVersion;
    expect((await getProfile(t.db, aina.id)).qrVersion).toBe(version);
    expect((await getProfile(t.db, sam.id)).qrVersion).toBeNull();
    // The picture served carries the version the page asked for it by.
    expect(await getBillPayerQr(t.db, fariq, billId)).toMatchObject({ contentType: 'image/png', version });
    expect((await refusal(getBillPayerQr(t.db, sam, billId))).kind).toBe('not_found');
    // Asked for under another event's address, it isn't there.
    const other = await eventWithMembers(t.db, fariq, [], 'Karaoke');
    expect((await refusal(getBillPayerQr(t.db, fariq, billId, other.eventId))).kind).toBe('not_found');
    expect((await getBillPayerQr(t.db, fariq, billId, eventId))?.contentType).toBe('image/png');
  });
});
