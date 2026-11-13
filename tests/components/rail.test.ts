import { describe, it, expect } from 'vitest';
import { render } from './helpers';
import Rail from '../../src/components/Rail.astro';

describe('Rail', () => {
  it('lists Events and Account with the current one marked', async () => {
    const html = await render(Rail, { current: 'events' });
    expect(html).toMatch(/<nav[^>]+aria-label="Main"/);
    expect(html).toMatch(/<a[^>]+href="\/"[^>]+data-nav="events"[^>]+aria-label="Events"[^>]+aria-current="page"/);
    expect(html).toMatch(/<a[^>]+href="\/account"[^>]+data-nav="account"[^>]+aria-label="Account"/);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/<a[^>]+href="\/events\/new"[^>]+data-nav="new"[^>]+aria-label="New event"/);
    expect(html.match(/data-icon="/g)).toHaveLength(3);
    expect(html).toContain('--i: 0');
  });
  it('hides the indicator on a page outside the nav', async () => {
    expect(await render(Rail, { current: null })).toMatch(/class="indicator"[^>]+data-hidden/);
  });
  it('has no theme button', async () => expect(await render(Rail, { current: 'events' })).not.toContain('theme-btn'));
});
