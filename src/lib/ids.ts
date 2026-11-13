import { createHash, getRandomValues, randomBytes } from 'node:crypto';

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** A random 12-character base-62 id, for events, bills and the people on them. Appears in addresses. */
export function newId(): string {
  let id = '';
  const bytes = new Uint8Array(24);
  while (id.length < 12) {
    getRandomValues(bytes);
    for (const byte of bytes) {
      // 248 = 62 × 4: anything above would make the first characters more likely.
      if (byte < 248 && id.length < 12) id += ALPHABET[byte % 62];
    }
  }
  return id;
}

/** SHA-256 of an invite token, as hex. Only this is stored, so a token can't be read back out of the database. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** A new invitation link token (32 random bytes, base64url) and the hash to store for it. */
export function newInviteToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}
