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
});

it('zod and astro/zod are the same library instance', () => expect(astroZ.ZodObject).toBe(z.ZodObject));
