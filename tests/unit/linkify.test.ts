import { describe, it, expect } from 'vitest';
import { linkify } from '../../src/lib/linkify';

const text = (t: string) => ({ kind: 'text', text: t });
const link = (href: string) => ({ kind: 'link', text: href, href });

describe('linkify', () => {
  it('turns web addresses into links and keeps the rest as text', () =>
    expect(linkify('Photos: https://drive.google.com/drive/folders/abc?usp=sharing\nBring cash'))
      .toEqual([text('Photos: '), link('https://drive.google.com/drive/folders/abc?usp=sharing'), text('\nBring cash')]));
  it('leaves trailing punctuation and unmatched brackets outside the link', () => {
    expect(linkify('See https://example.com/a.')).toEqual([text('See '), link('https://example.com/a'), text('.')]);
    expect(linkify('(https://example.com/a)')).toEqual([text('('), link('https://example.com/a'), text(')')]);
    expect(linkify('https://en.wikipedia.org/wiki/Penang_(state)')).toEqual([link('https://en.wikipedia.org/wiki/Penang_(state)')]);
  });
  it('links only http and https addresses', () => {
    for (const plain of ['javascript:alert(1)', 'ftp://example.com/x', 'www.example.com', 'https://', '<b>bold</b>']) {
      expect(linkify(plain)).toEqual([text(plain)]);
    }
  });
  it('gives back the whole text when the pieces are joined', () => {
    const plan = 'Day 1: https://a.example/x, https://b.example/y!\nDay 2: rest';
    expect(linkify(plan).map(piece => piece.text).join('')).toBe(plan);
  });
  it('returns nothing for an empty plan', () => expect(linkify('')).toEqual([]));
});
