import type { IconName } from './icons';

export type Section = 'events' | 'new' | 'account';

/** The nav's items, in order. */
export const NAV_ITEMS: readonly { key: Section; href: string; label: string; icon: IconName }[] = [
  { key: 'events', href: '/', label: 'Events', icon: 'calendar' },
  { key: 'new', href: '/events/new', label: 'New event', icon: 'plus' },
  { key: 'account', href: '/account', label: 'Account', icon: 'person' },
];

/** Which nav item a page belongs to, or null for a page outside the nav. An event's own pages count as Events. */
export function sectionForPath(pathname: string): Section | null {
  if (pathname === '/events/new' || pathname === '/events/new/') return 'new';
  if (pathname === '/' || pathname.startsWith('/events/')) return 'events';
  if (pathname === '/account' || pathname.startsWith('/account/')) return 'account';
  return null;
}
