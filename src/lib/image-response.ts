/**
 * A picture Kabooom stored (a receipt photo or a payment QR code), served only as the image type its bytes showed when
 * it was saved, and never run as anything else.
 */
export function imageResponse(image: { contentType: string; data: Buffer }, cacheControl: string): Response {
  return new Response(new Uint8Array(image.data), {
    headers: {
      'Content-Type': image.contentType,
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
}

/**
 * How long a browser may keep a payment QR code. Pages ask for it at an address naming its version (`?v=`), and a new
 * picture gets a new one, so the current version can be kept for good. Any other address is checked on every view, so
 * a replaced or removed code never lingers.
 */
export function qrCacheControl(qr: { version: number }, url: URL): string {
  return url.searchParams.get('v') === String(qr.version) ? 'private, max-age=31536000, immutable' : 'private, no-cache';
}
