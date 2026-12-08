import { defineMiddleware } from 'astro:middleware';
import { getAuth } from './lib/auth';
import { withRetry } from './lib/db/client';
import { classifyPath, decide } from './lib/session';

/** Adds the sign-in library's cookies (a renewed or a cleared session) to a response. */
function withSessionCookies(response: Response, cookies: string[]): Response {
  for (const cookie of cookies) response.headers.append('Set-Cookie', cookie);
  return response;
}

/**
 * Runs before every page and action: finds out who is signed in, puts them on `locals.user`,
 * and turns away requests that may not go ahead (see `decide` in lib/session.ts).
 */
export const onRequest = defineMiddleware(async (context, next) => {
  const { locals, request, url } = context;

  // When this request already failed to load its session, Astro is now rendering the error page and
  // runs the middleware again with the same `locals`. Don't wait on a sleeping database a second time.
  if (locals.sessionFailed) return next();

  const access = classifyPath(url.pathname);
  // A daily job has no session to load: its secret is checked by the endpoint itself.
  if (access === 'asset' || access === 'auth-api' || access === 'cron') return next();

  let result;
  try {
    // A free database sleeps when idle; one retry covers the moment it takes to wake.
    result = await withRetry(() => getAuth().api.getSession({ headers: request.headers, returnHeaders: true }));
  } catch (error) {
    locals.user = null;
    locals.sessionFailed = true;
    throw error;
  }
  const session = result.response;
  // Loading a session can renew it (sessions last 30 days and renew while in use). The renewal is a new
  // cookie, and it must reach the browser, or the browser still drops the session 30 days after sign-in.
  const sessionCookies = result.headers?.getSetCookie() ?? [];
  locals.user = session
    ? { id: session.user.id, name: session.user.name, email: session.user.email, image: session.user.image ?? null }
    : null;

  const decision = decide({ access, user: locals.user, method: request.method, pathname: url.pathname, search: url.search });
  if (decision.kind === 'redirect') {
    // 303 after a form post, so the browser fetches the next page with GET.
    const status = request.method === 'GET' || request.method === 'HEAD' ? 302 : 303;
    const redirect = new Response(null, { status, headers: { Location: decision.to, 'X-Robots-Tag': 'noindex' } });
    return withSessionCookies(redirect, sessionCookies);
  }

  const response = await next();
  // Only the landing page may appear in search engines.
  if (url.pathname !== '/') response.headers.set('X-Robots-Tag', 'noindex');
  // What's made for someone signed in is not kept by the browser, so Back after Sign out can't show it again with their
  // name and email. A response that already says how it may be kept (a receipt photo) keeps saying it.
  if (locals.user && !response.headers.has('Cache-Control')) response.headers.set('Cache-Control', 'no-store');
  return withSessionCookies(response, sessionCookies);
});
