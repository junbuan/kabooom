import { describe, it, expect } from 'vitest';
import { NAV_ITEMS, sectionForPath } from '../../src/lib/nav';

describe('navigation', () => {
  it('has Events, New event and Account, in that order', () =>
    expect(NAV_ITEMS).toEqual([
      { key: 'events', href: '/', label: 'Events', icon: 'calendar' },
      { key: 'new', href: '/events/new', label: 'New event', icon: 'plus' },
      { key: 'account', href: '/account', label: 'Account', icon: 'person' },
    ]));
  it.each([
    ['/', 'events'], ['/events/abc', 'events'], ['/events/abc/bills/x', 'events'], ['/events/new', 'new'],
    ['/account', 'account'], ['/account/', 'account'], ['/invite/abc', null], ['/signin', null], ['/nope', null],
  ])(
    '%s belongs to %s', (path, section) => expect(sectionForPath(path)).toBe(section));
});
