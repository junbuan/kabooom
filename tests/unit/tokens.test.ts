import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { contrastRatio } from '../../src/lib/color';

const css = readFileSync('src/styles/tokens.css', 'utf8');
const token = (name: string) => css.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();

const palette: Record<string, string> = {
  '--bg': '#FDF7EA', '--tile': '#F5EBDC', '--tile-hover': '#EFE2CF', '--panel': '#FCE4C6',
  '--strong': '#364224', '--on-strong': '#FDF7EA', '--ink': '#3C3C2A', '--body-text': '#4A4936',
  '--muted': '#68665A', '--brand': '#90623C', '--link': '#7E5230', '--olive': '#605C42',
  '--khaki': '#8C8466', '--tan': '#AEA284', '--accent': '#F6A426', '--focus': '#1D6FE0',
  '--danger': '#A63A2B', '--success': '#47682F',
  '--tagline-1': '#978B6B', '--tagline-2': '#7C7558', '--tagline-3': '#605C42',
};

describe('design tokens', () => {
  it.each(Object.entries(palette))('%s is %s', (name, value) => expect(token(name)?.toUpperCase()).toBe(value.toUpperCase()));

  it.each([
    ['--ink', '--bg', 4.5], ['--body-text', '--bg', 4.5], ['--muted', '--tile', 4.5], ['--link', '--tile', 4.5],
    ['--on-strong', '--strong', 4.5], ['--danger', '--bg', 4.5], ['--success', '--bg', 4.5],
    ['--tagline-1', '--bg', 3], ['--tagline-2', '--bg', 3], ['--tagline-3', '--bg', 3],
  ])('%s on %s reaches %d:1', (fg, bg, min) => expect(contrastRatio(palette[fg], palette[bg])).toBeGreaterThanOrEqual(min));
});
