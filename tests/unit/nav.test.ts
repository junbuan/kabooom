import { describe, it, expect } from 'vitest';
import { NAV_ITEMS, sectionForPath } from '../../src/lib/nav';

describe('navigation', () => {
  it('has Events and Account, in that order', () =>
    expect(NAV_ITEMS).toEqual([
      { key: 'events', href: '/', label: 'Events', icon: 'calendar' },
      { key: 'account', href: '/account', label: 'Account', icon: 'person' },
    ]));
  it.each([['/', 'events'], ['/account', 'account'], ['/account/', 'account'], ['/signin', null], ['/nope', null]])(
    '%s belongs to %s', (path, section) => expect(sectionForPath(path)).toBe(section));
});
