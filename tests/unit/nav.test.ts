import { describe, it, expect } from 'vitest';
import { NAV_ITEMS, sectionForPath } from '../../src/lib/nav';

describe('navigation', () => {
  it('has Home, Events, Activity and Account, in that order', () =>
    expect(NAV_ITEMS).toEqual([
      { key: 'home', href: '/', label: 'Home', icon: 'home' },
      { key: 'events', href: '/events', label: 'Events', icon: 'calendar' },
      { key: 'activity', href: '/activity', label: 'Activity', icon: 'bell' },
      { key: 'account', href: '/account', label: 'Account', icon: 'person' },
    ]));
  it.each([
    ['/', 'home'], ['/events', 'events'], ['/events/', 'events'], ['/events/new', 'events'], ['/events/abc', 'events'],
    ['/events/abc/bills/x', 'events'], ['/activity', 'activity'], ['/activity/', 'activity'], ['/account', 'account'], ['/account/', 'account'], ['/invite/abc', null],
    ['/join/abc', null], ['/signin', null], ['/eventsx', null], ['/nope', null],
  ])('%s belongs to %s', (path, section) => expect(sectionForPath(path)).toBe(section));
});
