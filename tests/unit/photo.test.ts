import { describe, it, expect } from 'vitest';
import { MAX_PHOTO_BYTES, sniffImageType } from '../../src/lib/receipts/photo';

const bytes = (...values: number[]) => new Uint8Array(values);
const text = (s: string) => [...new TextEncoder().encode(s)];

describe('sniffImageType', () => {
  it.each([
    ['a JPEG', bytes(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10), 'image/jpeg'],
    ['a PNG', bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00), 'image/png'],
    ['a WebP', bytes(...text('RIFF'), 1, 2, 3, 4, ...text('WEBPVP8 ')), 'image/webp'],
    ['an HTML page', bytes(...text('<!doctype html><p>hello')), null],
    ['nothing at all', new Uint8Array(), null],
    ['a GIF', bytes(...text('GIF89a'), 1, 0, 1, 0), null],
    ['a JPEG header cut short', bytes(0xff, 0xd8), null],
    ['a RIFF file that is not WebP', bytes(...text('RIFF'), 1, 2, 3, 4, ...text('WAVE')), null],
  ])('%s is %s', (_, input, type) => expect(sniffImageType(input)).toBe(type));

  it('allows photos up to 1.5 MiB', () => expect(MAX_PHOTO_BYTES).toBe(1_572_864));
});
