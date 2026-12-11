import type { IconName } from './icons';

export type Section = 'home' | 'events' | 'notifications' | 'account';

/**
 * The nav's items, in order (spec §6.1). New event lives on the Events page; the bell, whose page is Notifications (once Activity), sits before
 * Account. Its name here is "Alerts": every name in the nav is set at the same size in an item of a fixed width, and "Notifications" is half
 * as long again as the longest of the others and would not fit its item at that size on a phone.
 */
export const NAV_ITEMS: readonly { key: Section; href: string; label: string; icon: IconName }[] = [
  { key: 'home', href: '/', label: 'Home', icon: 'home' },
  { key: 'events', href: '/events', label: 'Events', icon: 'calendar' },
  { key: 'notifications', href: '/notifications', label: 'Alerts', icon: 'bell' },
  { key: 'account', href: '/account', label: 'Account', icon: 'person' },
];

/** Which nav item a page belongs to, or null for a page outside the nav. New event and an event's own pages count as Events. */
export function sectionForPath(pathname: string): Section | null {
  if (pathname === '/') return 'home';
  if (pathname === '/events' || pathname.startsWith('/events/') || pathname === '/search') return 'events';
  // /activity is the old address of Notifications: it only passes people on to the new one.
  if (pathname === '/notifications' || pathname === '/notifications/' || pathname === '/activity' || pathname === '/activity/') return 'notifications';
  if (pathname === '/account' || pathname.startsWith('/account/')) return 'account';
  return null;
}

/** What the nav's bell says it is for: how many notifications are new, and whether something is waiting on you. */
export function bellLabel(unread: number, todo: boolean): string {
  const parts = ['Alerts'];
  if (unread > 0) parts.push(`${unread >= 100 ? '99+' : unread} new`);
  if (todo) parts.push('something is waiting for you');
  return parts.join(', ');
}

/** The count drawn on the bell: a digit, then "9+" once it takes two. */
export const bellBadge = (unread: number): string => (unread > 9 ? '9+' : String(unread));
