import { describe, it, expect } from 'vitest';
import { render } from './helpers';
import ErrorPanel from '../../src/components/ErrorPanel.astro';

describe('ErrorPanel', () => {
  it('shows a heading, an explanation and one way forward', async () => {
    const html = await render(ErrorPanel, { heading: 'Page not found', text: 'Nothing here.', href: '/', label: 'Back to Kabooom' });
    expect(html).toMatch(/<h1[^>]*>Page not found<\/h1>/);
    expect(html).toContain('Nothing here.');
    expect(html).toMatch(/<a[^>]+href="\/"[^>]*>Back to Kabooom<\/a>/);
    expect(html).not.toContain('data-astro-reload');
  });
  it('can ask for a full reload of the same address', async () => {
    const html = await render(ErrorPanel, { heading: 'Something went wrong', text: 'x', href: '/account?saved=1', label: 'Try again', reload: true });
    expect(html).toMatch(/<a[^>]+href="\/account\?saved=1"[^>]+data-astro-reload[^>]*>Try again<\/a>/);
  });
});
