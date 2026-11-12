import { describe, it, expect } from 'vitest';
import { contrastRatio } from '../../src/lib/color';

describe('contrastRatio', () => {
  it('is 21 for black on white', () => expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1));
  it('is 1 for a colour on itself', () => expect(contrastRatio('#90623C', '#90623C')).toBeCloseTo(1, 5));
  it('does not depend on the order', () =>
    expect(contrastRatio('#FDF7EA', '#3C3C2A')).toBeCloseTo(contrastRatio('#3C3C2A', '#FDF7EA'), 5));
});
