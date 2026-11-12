import { defineMiddleware } from 'astro:middleware';
import { getAuth } from './lib/auth';
import { withRetry } from './lib/db/client';
import { classifyPath, decide } from './lib/session';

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
  if (access === 'asset' || access === 'auth-api') return next();

  let session;
  try {
    // A free database sleeps when idle; one retry covers the moment it takes to wake.
    session = await withRetry(() => getAuth().api.getSession({ headers: request.headers }));
  } catch (error) {
    locals.user = null;
    locals.sessionFailed = true;
    throw error;
  }
  locals.user = session
    ? { id: session.user.id, name: session.user.name, email: session.user.email, image: session.user.image ?? null }
    : null;

  const decision = decide({ access, user: locals.user, method: request.method, pathname: url.pathname, search: url.search });
  if (decision.kind === 'redirect') {
    // 303 after a form post, so the browser fetches the next page with GET.
    const status = request.method === 'GET' || request.method === 'HEAD' ? 302 : 303;
    return new Response(null, { status, headers: { Location: decision.to, 'X-Robots-Tag': 'noindex' } });
  }

  const response = await next();
  // Only the landing page may appear in search engines.
  if (url.pathname !== '/') response.headers.set('X-Robots-Tag', 'noindex');
  return response;
});
