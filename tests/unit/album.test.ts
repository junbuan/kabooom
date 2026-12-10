import { describe, expect, it } from 'vitest';
import { ALBUM_MAX, albumHost, normaliseAlbumUrl } from '../../src/lib/album';

/** The link to an event's photos: only ever a web address. */

describe('normaliseAlbumUrl', () => {
  it('keeps a web address, and nothing removes the link', () => {
    expect(normaliseAlbumUrl('https://photos.app.goo.gl/abc123')).toEqual({ ok: true, url: 'https://photos.app.goo.gl/abc123' });
    expect(normaliseAlbumUrl('  http://example.com/album?id=7&x=y  ')).toEqual({ ok: true, url: 'http://example.com/album?id=7&x=y' });
    expect(normaliseAlbumUrl('')).toEqual({ ok: true, url: null });
    expect(normaliseAlbumUrl('   \n ')).toEqual({ ok: true, url: null });
  });

  it('puts https in front of an address typed without it', () => {
    expect(normaliseAlbumUrl('photos.app.goo.gl/abc123')).toEqual({ ok: true, url: 'https://photos.app.goo.gl/abc123' });
    expect(normaliseAlbumUrl('www.icloud.com/sharedalbum/#B0abc')).toEqual({ ok: true, url: 'https://www.icloud.com/sharedalbum/#B0abc' });
  });

  it('refuses anything that is not a web address, never dressing it up as one', () => {
    for (const bad of ['javascript:alert(1)', 'JavaScript:alert(1)', 'data:text/html,<b>x</b>', 'file:///etc/passwd', 'mailto:a@b.co', 'tel:+60123456789', 'ftp://example.com/x',
      'not a link', 'https://', 'https://nodot', 'https://user:pass@example.com/', 'https://a b.com']) {
      expect(normaliseAlbumUrl(bad), bad).toEqual({ ok: false, message: "That doesn't look like a web address. Paste the link to the photos." });
    }
  });

  it(`is refused past ${ALBUM_MAX} characters, counted as letters`, () => {
    const base = 'https://example.com/';
    expect(normaliseAlbumUrl(base + 'a'.repeat(ALBUM_MAX - base.length)).ok).toBe(true);
    expect(normaliseAlbumUrl(base + 'a'.repeat(ALBUM_MAX - base.length + 1))).toEqual({ ok: false, message: 'Keep the link to 500 characters or fewer.' });
  });
});

describe('albumHost', () => {
  it('names the site, without www', () => {
    expect(albumHost('https://www.icloud.com/sharedalbum/')).toBe('icloud.com');
    expect(albumHost('https://photos.app.goo.gl/abc')).toBe('photos.app.goo.gl');
    expect(albumHost('nonsense')).toBe('');
  });
});
