import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { z as astroZ } from 'astro/zod';
import { displayNameSchema } from '../../src/lib/account';

const message = (value: string) => displayNameSchema.safeParse(value).error?.issues[0].message;

describe('displayNameSchema', () => {
  it('trims', () => expect(displayNameSchema.parse('  Aina  ')).toBe('Aina'));
  it('accepts 50 characters and emoji', () => {
    expect(displayNameSchema.parse('a'.repeat(50))).toHaveLength(50);
    expect(displayNameSchema.parse('Aina 🎉')).toBe('Aina 🎉');
  });
  it('refuses an empty or all-space name', () => {
    expect(message('')).toBe('Enter a name.');
    expect(message('   ')).toBe('Enter a name.');
  });
  it('refuses 51 characters', () => expect(message('a'.repeat(51))).toBe('Keep it to 50 characters or fewer.'));
  // The name goes into the subject of invitations, and sits among other people's words on every page.
  it('keeps line breaks, tabs and marks that turn text round out of a name', () => {
    expect(displayNameSchema.parse('Aina\r\nBcc: a@example.com')).toBe('Aina Bcc: a@example.com');
    expect(displayNameSchema.parse('Aina\tBinti  Ali')).toBe('Aina Binti Ali');
    expect(displayNameSchema.parse('\u202eAina\u202c')).toBe('Aina');
    expect(displayNameSchema.parse('Ai\u0000na')).toBe('Ai na');
  });
  it('refuses a name nobody could see', () => {
    expect(message('\u200b')).toBe('Enter a name.');
    expect(message('\u2060\u200d')).toBe('Enter a name.');
    expect(message('\u202e')).toBe('Enter a name.');
  });
  it('takes names in any script, and one that is only an emoji', () => {
    for (const name of ['சிவா', '陈美玲', 'نور', 'Zoë O’Brien-Lim', '🎉', '👩‍👩‍👧']) expect(displayNameSchema.parse(name)).toBe(name);
  });
});

it('zod and astro/zod are the same library instance', () => expect(astroZ.ZodObject).toBe(z.ZodObject));
