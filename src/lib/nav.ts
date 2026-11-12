import type { IconName } from './icons';

export type Section = 'events' | 'account';

/** The nav's items, in order. The events plan adds "New event" here. */
export const NAV_ITEMS: readonly { key: Section; href: string; label: string; icon: IconName }[] = [
  { key: 'events', href: '/', label: 'Events', icon: 'calendar' },
  { key: 'account', href: '/account', label: 'Account', icon: 'person' },
];

/** Which nav item a page belongs to, or null for a page outside the nav. */
export function sectionForPath(pathname: string): Section | null {
  if (pathname === '/') return 'events';
  if (pathname === '/account' || pathname.startsWith('/account/')) return 'account';
  return null;
}
