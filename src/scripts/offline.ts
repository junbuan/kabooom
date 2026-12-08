/**
 * Registers the service worker (public/sw.js), whose one job is a friendly page when there is no connection (review #16).
 * Nothing depends on it: a browser without service workers, or one that refuses it, shows its own error page offline, as
 * before. Its address is fixed at the site's root, so it covers every page.
 */
export function registerOfflinePage(): void {
  if (!('serviceWorker' in navigator)) return;
  const register = () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
  };
  // After the page has loaded: the first visit comes first.
  if (document.readyState === 'complete') register();
  else addEventListener('load', register, { once: true });
}
