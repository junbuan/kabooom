import { describe, it, expect } from 'vitest';
import { bellBadge, bellLabel, NAV_ITEMS, sectionForPath } from '../../src/lib/nav';

describe('navigation', () => {
  it('has Home, Events, Notifications and Account, in that order', () =>
    expect(NAV_ITEMS).toEqual([
      { key: 'home', href: '/', label: 'Home', icon: 'home' },
      { key: 'events', href: '/events', label: 'Events', icon: 'calendar' },
      { key: 'notifications', href: '/notifications', label: 'Notifications', icon: 'bell' },
      { key: 'account', href: '/account', label: 'Account', icon: 'person' },
    ]));
  it.each([
    ['/', 'home'], ['/events', 'events'], ['/events/', 'events'], ['/events/new', 'events'], ['/events/abc', 'events'],
    ['/events/abc/bills/x', 'events'], ['/notifications', 'notifications'], ['/notifications/', 'notifications'], ['/activity', 'notifications'], ['/activity/', 'notifications'], ['/account', 'account'], ['/account/', 'account'], ['/invite/abc', null],
    ['/join/abc', null], ['/signin', null], ['/eventsx', null], ['/nope', null],
  ])('%s belongs to %s', (path, section) => expect(sectionForPath(path)).toBe(section));
});

describe('the bell', () => {
  it.each([
    [0, false, 'Notifications'],
    [0, true, 'Notifications, something is waiting for you'],
    [1, false, 'Notifications, 1 new'],
    [3, true, 'Notifications, 3 new, something is waiting for you'],
    [99, false, 'Notifications, 99 new'],
    [100, false, 'Notifications, 99+ new'],
  ])('with %i new and waiting=%s it is called "%s"', (unread, todo, label) => expect(bellLabel(unread, todo)).toBe(label));

  it.each([[1, '1'], [9, '9'], [10, '9+'], [100, '9+']])('draws %i as %s', (unread, text) => expect(bellBadge(unread)).toBe(text));
});

