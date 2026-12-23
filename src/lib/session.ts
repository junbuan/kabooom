/** The signed-in person, as pages and actions see them on `Astro.locals.user`. */
export interface SessionUser {
  id: string;
  name: string;
  email: string;
  image: string | null;
}

/** A page's address without slashes at the end: with one, it is the same page. */
function withoutSlash(pathname: string): string {
  let end = pathname.length;
  while (end > 1 && pathname[end - 1] === '/') end--;
  return pathname.slice(0, end);
}

/**
 * Where to go after signing in. Only a plain path on this site is honoured; anything else goes home.
 * That keeps a crafted `?next=` from sending someone to another site, back into sign-in, or to an endpoint.
 */
export function safeNext(next: string | null | undefined): string {
  if (typeof next !== 'string' || next.length === 0 || next.length > 512) return '/';
  if (next[0] !== '/' || next[1] === '/' || next[1] === '\\') return '/';
  // No backslashes or control characters anywhere: browsers treat some of them as slashes.
  if (/[\\\u0000-\u001f\u007f]/.test(next)) return '/';
  const path = withoutSlash(next.split(/[?#]/, 1)[0]);
  if (path === '/signin' || path === '/welcome' || path === '/api' || path.startsWith('/api/')) return '/';
  return next;
}

/** Whether an address is an invitation (`/join/<token>`, a shared link, or `/invite/<token>`, one emailed): where signing in leads straight back to. */
export function isInvitationPath(path: string): boolean {
  return /^\/(?:join|invite)\/[^/?#]+/.test(path);
}

export type Access = 'asset' | 'auth-api' | 'cron' | 'public' | 'signin' | 'welcome' | 'private';

/** The pages of words that anyone may read, signed in or not: they are linked from the sign-in page and from every footer. */
export const OPEN_PAGES: ReadonlySet<string> = new Set(['/privacy', '/privacy/ms', '/terms', '/help', '/contact']);

/**
 * The only addresses that skip the sign-in check as files. `/og.png` is the link-preview picture, which chat apps fetch
 * without signing in. The rest make Kabooom installable and give it an offline page (review #16): a browser asks for the
 * manifest, the icons and the service worker before anyone has signed in, and the offline page must open with no connection
 * to sign in with. This is a fixed list on purpose: a page address can contain a dot (an event id is free text in its
 * route), so merely looking like a file must never be enough to get past the guard.
 */
const PUBLIC_FILES = new Set([
  '/favicon.svg', '/favicon.ico', '/robots.txt', '/og.png',
  '/manifest.webmanifest', '/sw.js', '/offline.html', '/apple-touch-icon.png',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-512.png',
]);

/** What kind of address this is, as far as signing in is concerned. Unknown addresses are private. */
export function classifyPath(pathname: string): Access {
  if (pathname.startsWith('/_astro/') || PUBLIC_FILES.has(pathname)) return 'asset';
  if (pathname.startsWith('/api/auth/')) return 'auth-api';
  // The daily jobs carry their own secret instead of a session (spec §6.4).
  if (pathname.startsWith('/api/cron/')) return 'cron';
  if (pathname === '/' || pathname === '/404' || pathname === '/500') return 'public';
  // An invitation or invite link shows a summary to someone signed out, so it can't send them to sign in first.
  if (pathname.startsWith('/invite/') || pathname.startsWith('/join/')) return 'public';
  const page = withoutSlash(pathname);
  if (OPEN_PAGES.has(page)) return 'public';
  if (page === '/signin') return 'signin';
  if (page === '/welcome') return 'welcome';
  return 'private';
}

export type Decision = { kind: 'continue' } | { kind: 'redirect'; to: string };

const CONTINUE: Decision = { kind: 'continue' };
const redirect = (to: string): Decision => ({ kind: 'redirect', to });

/** Whether a request may go ahead, or where it must go first. The first matching rule wins. */
export function decide(input: { access: Access; user: SessionUser | null; method: string; pathname: string; search: string }): Decision {
  const { access, user, method, pathname, search } = input;
  if (access === 'asset' || access === 'auth-api' || access === 'cron') return CONTINUE;

  const nextParam = new URLSearchParams(search).get('next');

  // Someone who signed in by email code has no name yet: ask for one before anything else.
  if (user && user.name.trim() === '' && access !== 'welcome') {
    const destination = access === 'signin' ? safeNext(nextParam) : pathname + search;
    return redirect(`/welcome?next=${encodeURIComponent(destination)}`);
  }

  if (access === 'signin') return user ? redirect(safeNext(nextParam)) : CONTINUE;

  if (access === 'welcome') {
    if (!user) return redirect('/signin');
    return user.name.trim() === '' ? CONTINUE : redirect(safeNext(nextParam));
  }

  if (access === 'public') return CONTINUE;

  if (!user) {
    // A form post that lost its session comes back to the page, not to the half-finished post.
    const destination = method === 'GET' || method === 'HEAD' ? pathname + search : pathname;
    return redirect(`/signin?next=${encodeURIComponent(destination)}`);
  }
  return CONTINUE;
}
