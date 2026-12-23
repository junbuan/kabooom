import { describe, it, expect } from 'vitest';
import { safeNext, classifyPath, decide, isInvitationPath, type SessionUser } from '../../src/lib/session';

const named: SessionUser = { id: 'u1', name: 'Aina', email: 'aina@example.com', image: null };
const nameless: SessionUser = { ...named, name: '' };
const go = (to: string) => ({ kind: 'redirect', to });
const stay = { kind: 'continue' };

describe('safeNext', () => {
  it.each(['/account', '/events/abc?x=1', '/'])('keeps %s', path => expect(safeNext(path)).toBe(path));
  it.each([
    [null], [undefined], [''], ['account'], ['//evil.example'], ['/\\evil.example'], ['https://evil.example/'],
    ['javascript:alert(1)'], ['/signin'], ['/signin?next=/account'], ['/welcome'], ['/api/auth/sign-out'],
    ['/a\nb'], ['/' + 'a'.repeat(600)],
    // With a slash at the end they are the same pages: signing in must not lead back to signing in.
    ['/signin/'], ['/signin/?next=/account'], ['/signin#top'], ['/welcome/'], ['/api'],
  ])('sends %j home', value => expect(safeNext(value as string)).toBe('/'));
});

describe('isInvitationPath', () => {
  it.each(['/join/abc123', '/invite/abc_DEF-9', '/join/abc?x=1', '/invite/abc#top'])('%s is an invitation', path => expect(isInvitationPath(path)).toBe(true));
  it.each(['/', '/join', '/join/', '/invite', '/events/abc', '/joined/abc', '/x/join/abc', '', 'join/abc'])('%j is not', path => expect(isInvitationPath(path)).toBe(false));
});

describe('classifyPath', () => {
  it.each([
    ['/_astro/main.abc.css', 'asset'], ['/favicon.svg', 'asset'], ['/robots.txt', 'asset'], ['/favicon.ico', 'asset'], ['/og.png', 'asset'],
    // What makes the site installable and gives it an offline page: asked for before anyone has signed in.
    ['/manifest.webmanifest', 'asset'], ['/sw.js', 'asset'], ['/offline.html', 'asset'], ['/apple-touch-icon.png', 'asset'],
    ['/icons/icon-192.png', 'asset'], ['/icons/icon-512.png', 'asset'], ['/icons/icon-maskable-512.png', 'asset'],
    ['/api/auth/get-session', 'auth-api'], ['/', 'public'], ['/404', 'public'], ['/500', 'public'],
    ['/invite/abc', 'public'], ['/join/abc', 'public'],
    // The words anyone may read: help, privacy (in both languages), terms and contact, with or without a trailing slash.
    ['/privacy', 'public'], ['/privacy/ms', 'public'], ['/privacy/', 'public'], ['/terms', 'public'], ['/help', 'public'], ['/contact', 'public'], ['/contact/', 'public'],
    ['/privacy/en', 'private'], ['/privacyx', 'private'], ['/terms/x', 'private'], ['/help/me', 'private'],
    ['/signin', 'signin'], ['/signin/', 'signin'], ['/welcome', 'welcome'], ['/welcome/', 'welcome'], ['/account', 'private'], ['/signinx', 'private'], ['/events/abc', 'private'], ['/nope', 'private'],
    ['/api/cron/reminders', 'cron'], ['/api/cronjob', 'private'],
  ])('%s is %s', (path, access) => expect(classifyPath(path)).toBe(access));

  // A page address may contain a dot (an event id is free text in the route), so looking like a file
  // must never be enough to skip the sign-in check.
  it.each(['/events/abc.png', '/account.json', '/account.html', '/events/x.css', '/icons/icon-192.png.json', '/icons/other.png', '/sw.js/x', '/offline.html.bak'])('%s is still private', path =>
    expect(classifyPath(path)).toBe('private'));
});

describe('decide', () => {
  const at = (access: string, user: SessionUser | null, pathname: string, search = '', method = 'GET') =>
    decide({ access: access as never, user, method, pathname, search });

  it('lets anyone see the landing page', () => expect(at('public', null, '/')).toEqual(stay));
  // The daily job's secret is its guard (spec §6.4); it never has a session.
  it('lets the cron job through without a session', () => expect(at('cron', null, '/api/cron/reminders')).toEqual(stay));
  it('sends a signed-out visitor to sign in and remembers where they were going', () =>
    expect(at('private', null, '/account', '?tab=1')).toEqual(go('/signin?next=%2Faccount%3Ftab%3D1')));
  it('drops the query when the interrupted request was a form post', () =>
    expect(at('private', null, '/account', '?_action=account.updateName', 'POST')).toEqual(go('/signin?next=%2Faccount')));
  it('lets a signed-in visitor through', () => expect(at('private', named, '/account')).toEqual(stay));
  it('forwards a signed-in visitor away from sign-in', () => {
    expect(at('signin', named, '/signin', '?next=%2Faccount')).toEqual(go('/account'));
    expect(at('signin', named, '/signin', '?next=%2F%2Fevil.example')).toEqual(go('/'));
  });
  it('shows sign-in to a signed-out visitor', () => expect(at('signin', null, '/signin')).toEqual(stay));
  it('asks a nameless user for a name before anything else', () => {
    expect(at('private', nameless, '/account')).toEqual(go('/welcome?next=%2Faccount'));
    expect(at('public', nameless, '/')).toEqual(go('/welcome?next=%2F'));
    expect(at('signin', nameless, '/signin', '?next=%2Faccount')).toEqual(go('/welcome?next=%2Faccount'));
  });
  it('asks a nameless user opening a join link for a name, then comes back', () =>
    expect(at('public', nameless, '/join/abc')).toEqual(go('/welcome?next=%2Fjoin%2Fabc')));
  it('shows welcome only to a nameless user', () => {
    expect(at('welcome', nameless, '/welcome')).toEqual(stay);
    expect(at('welcome', named, '/welcome', '?next=%2Faccount')).toEqual(go('/account'));
    expect(at('welcome', null, '/welcome')).toEqual(go('/signin'));
  });
});
