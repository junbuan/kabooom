import { describe, it, expect } from 'vitest';
import { render } from './helpers';
import Icon from '../../src/components/Icon.astro';

describe('Icon', () => {
  it('draws a line icon in the shared format', async () => {
    const html = await render(Icon, { name: 'calendar', class: 'big' });
    for (const attr of ['viewBox="0 0 24 24"', 'fill="none"', 'stroke="currentColor"', 'stroke-width="1.8"',
      'stroke-linecap="round"', 'stroke-linejoin="round"', 'aria-hidden="true"', 'data-icon="calendar"', 'class="big"'])
      expect(html).toContain(attr);
    expect(html).toContain('<rect');
  });
});
