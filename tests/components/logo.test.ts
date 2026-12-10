import { describe, it, expect } from 'vitest';
import { render } from './helpers';
import Logo from '../../src/components/Logo.astro';

describe('Logo', () => {
  it('draws the ticket beside the wordmark and links home', async () => {
    const html = await render(Logo);
    // The ticket's outline (a notch cut from each side) and the one amber dot on its stub.
    expect(html).toContain('M96 150H168A28 28 0 0 0 224 150H416');
    expect(html.match(/<circle/g)).toHaveLength(1);
    expect(html).toContain('Kaboom');
    expect(html).not.toContain('Kaboom!');
    expect(html).toMatch(/<a[^>]+href="\/"[^>]+aria-label="Kaboom home"/);
    expect(html).toMatch(/<svg[^>]+aria-hidden="true"/);
  });
});
