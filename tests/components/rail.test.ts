import { describe, it, expect } from 'vitest';
import { render } from './helpers';
import Rail from '../../src/components/Rail.astro';

describe('Rail', () => {
  it('lists Home, Events, Activity and Account with the current one marked', async () => {
    const html = await render(Rail, { current: 'home' });
    expect(html).toMatch(/<nav[^>]+aria-label="Main"/);
    expect(html).toMatch(/<a[^>]+href="\/"[^>]+data-nav="home"[^>]+aria-label="Home"[^>]+aria-current="page"/);
    expect(html).toMatch(/<a[^>]+href="\/events"[^>]+data-nav="events"[^>]+aria-label="Events"/);
    expect(html).toMatch(/<a[^>]+href="\/activity"[^>]+data-nav="activity"[^>]+aria-label="Activity"/);
    expect(html).toMatch(/<a[^>]+href="\/account"[^>]+data-nav="account"[^>]+aria-label="Account"/);
    expect(html.indexOf('data-nav="activity"')).toBeGreaterThan(html.indexOf('data-nav="events"'));
    expect(html.indexOf('data-nav="activity"')).toBeLessThan(html.indexOf('data-nav="account"'));
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html.match(/data-icon="/g)).toHaveLength(4);
    expect(html).toContain('data-icon="bell"');
    expect(html).toContain('--i: 0');
  });
  it('puts the indicator on Activity, the third item, on its page', async () =>
    expect(await render(Rail, { current: 'activity' })).toContain('--i: 2'));
  it('hides the indicator on a page outside the nav', async () => {
    expect(await render(Rail, { current: null })).toMatch(/class="indicator"[^>]+data-hidden/);
  });
  it('has the light and dark button under the nav, outside it, so it is never counted among the pages', async () => {
    const html = await render(Rail, { current: 'home' });
    expect(html.match(/theme-btn/g)).toHaveLength(1);
    expect(html.indexOf('theme-btn')).toBeGreaterThan(html.indexOf('</nav>'));
    expect(html).toMatch(/<button[^>]+aria-label="Dark mode"/);
  });
});
