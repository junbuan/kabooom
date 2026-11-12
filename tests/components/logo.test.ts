import { describe, it, expect } from 'vitest';
import { render } from './helpers';
import Logo from '../../src/components/Logo.astro';

describe('Logo', () => {
  it('draws three circles beside the wordmark and links home', async () => {
    const html = await render(Logo);
    expect(html.match(/<circle/g)).toHaveLength(3);
    expect(html).toContain('Kaboom');
    expect(html).not.toContain('Kaboom!');
    expect(html).toMatch(/<a[^>]+href="\/"[^>]+aria-label="Kaboom home"/);
    expect(html).toMatch(/<svg[^>]+aria-hidden="true"/);
  });
});
