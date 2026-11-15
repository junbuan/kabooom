import type { IconName } from './icons';

export type Section = 'home' | 'events' | 'activity' | 'account';

/** The nav's items, in order (spec §6.1). New event lives on the Events page; Activity sits before Account. */
export const NAV_ITEMS: readonly { key: Section; href: string; label: string; icon: IconName }[] = [
  { key: 'home', href: '/', label: 'Home', icon: 'home' },
  { key: 'events', href: '/events', label: 'Events', icon: 'calendar' },
  { key: 'activity', href: '/activity', label: 'Activity', icon: 'bell' },
  { key: 'account', href: '/account', label: 'Account', icon: 'person' },
];

/** Which nav item a page belongs to, or null for a page outside the nav. New event and an event's own pages count as Events. */
export function sectionForPath(pathname: string): Section | null {
  if (pathname === '/') return 'home';
  if (pathname === '/events' || pathname.startsWith('/events/')) return 'events';
  if (pathname === '/activity' || pathname === '/activity/') return 'activity';
  if (pathname === '/account' || pathname.startsWith('/account/')) return 'account';
  return null;
}
