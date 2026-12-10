import { describe, it, expect } from 'vitest';
import { render } from './helpers';
import Icon from '../../src/components/Icon.astro';
import { ICON_BODIES, type IconName } from '../../src/lib/icons';

// The icons the design names (spec §4): states, money, actions and facts. Taking one away should be on purpose.
const DESIGNED = [
  'check', 'x', 'help', 'clock', 'x-circle', 'check-circle', 'info', 'alert',
  'arrow-up-right', 'arrow-down-left',
  'pencil', 'calendar-plus', 'trash', 'log-out', 'swap',
  'users', 'mail', 'receipt', 'chevron-right',
] as const;

describe('Icon', () => {
  it('draws a line icon in the shared format', async () => {
    const html = await render(Icon, { name: 'calendar', class: 'big' });
    for (const attr of ['viewBox="0 0 24 24"', 'fill="none"', 'stroke="currentColor"', 'stroke-width="1.8"',
      'stroke-linecap="round"', 'stroke-linejoin="round"', 'aria-hidden="true"', 'data-icon="calendar"', 'class="big"'])
      expect(html).toContain(attr);
    expect(html).toContain('<rect');
  });

  it('has every icon the design names', () => {
    for (const name of DESIGNED) expect(ICON_BODIES, name).toHaveProperty([name]);
  });

  it.each(Object.keys(ICON_BODIES) as IconName[])('draws %s in the shared format, hidden from screen readers', async name => {
    const html = await render(Icon, { name });
    for (const attr of ['viewBox="0 0 24 24"', 'fill="none"', 'stroke="currentColor"', 'stroke-width="1.8"',
      'stroke-linecap="round"', 'stroke-linejoin="round"', 'aria-hidden="true"', `data-icon="${name}"`])
      expect(html).toContain(attr);
    // Something is drawn: a shape with geometry, not an empty <svg>.
    expect(html).toMatch(/<(path|circle|rect)\b/);
  });
});
