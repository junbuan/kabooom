import { describe, it, expect } from 'vitest';
import { imageResponse, qrCacheControl } from '../../src/lib/image-response';

describe('a payment QR code served', () => {
  const qr = { version: 1794800775241 };

  it('is kept for good at the address of its current version', () => {
    expect(qrCacheControl(qr, new URL('http://x/account/pay-qr?v=1794800775241'))).toBe('private, max-age=31536000, immutable');
  });

  it('is checked on every view at any other address, so an old or bare one never shows a stale code', () => {
    expect(qrCacheControl(qr, new URL('http://x/account/pay-qr?v=1700000000000'))).toBe('private, no-cache');
    expect(qrCacheControl(qr, new URL('http://x/account/pay-qr'))).toBe('private, no-cache');
  });
});

describe('a stored picture served', () => {
  it('is only ever the image type its bytes showed, and never runs as a page', async () => {
    const response = imageResponse({ contentType: 'image/png', data: Buffer.from([1, 2, 3]) }, 'private, max-age=3600');
    const header = (name: string) => response.headers.get(name);
    expect(header('content-type')).toBe('image/png');
    expect(header('cache-control')).toBe('private, max-age=3600');
    expect(header('x-content-type-options')).toBe('nosniff');
    expect(header('content-security-policy')).toBe("default-src 'none'; sandbox");
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([1, 2, 3]);
  });
});
